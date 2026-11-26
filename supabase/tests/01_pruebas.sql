\set ON_ERROR_STOP 1
-- Supabase da SELECT por defecto a authenticated; lo imitamos.
grant select on all tables in schema public to authenticated;

create temp table ids as select
  create_staff('Admin', 'admin', '0000') as admin,
  create_staff('Ana', 'cajero', '1111') as caja,
  create_staff('Luis', 'almacen', '2222') as alm,
  'aaaaaaaa-0000-0000-0000-000000000001'::uuid as dev,
  'bbbbbbbb-0000-0000-0000-000000000001'::uuid as prod,
  'cccccccc-0000-0000-0000-000000000001'::uuid as sess;
grant select on ids to authenticated;
insert into devices values ('aaaaaaaa-0000-0000-0000-000000000001', 'C1', 'Caja');
insert into ncf_sequences values ('B02', 1, 2);

-- El PIN se verifica igual que en la app: sha256(salt:pin)
select 'pin ok' as check, pin_hash = encode(digest(salt || ':' || '1111', 'sha256'), 'hex') as pass from staff where name = 'Ana';

set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);

do $$
declare i ids; r jsonb; st int; n int; sale jsonb; ok boolean;
begin
  select * into i from ids;

  -- crear producto con existencia inicial
  perform save_product(jsonb_build_object('user_id', i.alm, 'initial_stock', 1000,
    'product', jsonb_build_object('id', i.prod, 'code', '7460123400128', 'name', 'Vaso foam 8 oz', 'category', 'desechables',
      'supplier', 'Dart', 'cost', 0.55, 'price_retail', 0.85, 'price_wholesale', 0.70, 'wholesale_min_units', 500, 'min_stock', 100),
    'presentations', jsonb_build_array(jsonb_build_object('id', 'dddddddd-0000-0000-0000-000000000001', 'label', 'Unidad', 'units', 1),
                                       jsonb_build_object('id', 'dddddddd-0000-0000-0000-000000000002', 'label', 'Fardo', 'units', 500))));
  select stock into st from products where id = i.prod; assert st = 1000, 'stock inicial ' || st;
  select count(*) into n from presentations where product_id = i.prod; assert n = 2;

  perform open_session(jsonb_build_object('id', i.sess, 'user_id', i.caja, 'opened_at', now(), 'opening_amount', 2000));
  perform open_session(jsonb_build_object('id', i.sess, 'user_id', i.caja, 'opened_at', now(), 'opening_amount', 2000)); -- reintento

  -- venta: 1 fardo (500 u.) a precio mayor 350 → total 413.00
  sale := jsonb_build_object('id', 'eeeeeeee-0000-0000-0000-000000000001', 'number', 1001, 'at', now(), 'user_id', i.caja,
    'session_id', i.sess, 'mode', 'detalle', 'discount', 0, 'receipt', 'ninguno',
    'lines', jsonb_build_array(jsonb_build_object('key', 'k1', 'product_id', i.prod, 'presentation_id', 'dddddddd-0000-0000-0000-000000000002',
      'name', 'Vaso foam 8 oz', 'presentation_label', 'Fardo', 'units_per', 500, 'qty', 1, 'unit_price', 350, 'retail_unit_price', 425,
      'wholesale_applied', true, 'subtotal', 350)),
    'payments', jsonb_build_array(jsonb_build_object('method', 'efectivo', 'amount', 500)));
  r := register_sale(sale);
  select stock into st from products where id = i.prod; assert st = 500, 'tras venta ' || st;
  r := register_sale(sale);  -- reenvío del mismo equipo (sin conexión): no duplica
  select stock into st from products where id = i.prod; assert st = 500, 'idempotencia ' || st;
  select total into n from sales where id = 'eeeeeeee-0000-0000-0000-000000000001'; -- 413
  assert (select total from sales where id = 'eeeeeeee-0000-0000-0000-000000000001') = 413.00;
  assert (select change from sales where id = 'eeeeeeee-0000-0000-0000-000000000001') = 87.00;
  assert (select stock_after from stock_movements where sale_id = 'eeeeeeee-0000-0000-0000-000000000001') = 500;

  -- venta con NCF: el servidor asigna la secuencia
  r := register_sale(sale || jsonb_build_object('id', 'eeeeeeee-0000-0000-0000-000000000002', 'number', 1002, 'ncf_type', 'B02'));
  assert r->>'ncf' = 'B0200000001', 'ncf ' || (r->>'ncf');
  -- número repetido (equipo reinstalado): toma el siguiente libre
  r := register_sale(sale || jsonb_build_object('id', 'eeeeeeee-0000-0000-0000-000000000003', 'number', 1001, 'ncf_type', 'B02'));
  assert (r->>'number')::int = 1003, 'numero ' || (r->>'number');
  assert r->>'ncf' = 'B0200000002';
  -- secuencia agotada
  begin
    r := register_sale(sale || jsonb_build_object('id', 'eeeeeeee-0000-0000-0000-000000000004', 'number', 1004, 'ncf_type', 'B02'));
    raise exception 'debió fallar NCF agotado';
  exception when sqlstate 'P0001' then assert sqlerrm like 'No quedan comprobantes%', sqlerrm; end;
  -- pago insuficiente
  begin
    r := register_sale(sale || jsonb_build_object('id', 'eeeeeeee-0000-0000-0000-000000000005', 'number', 1005,
         'payments', jsonb_build_array(jsonb_build_object('method', 'efectivo', 'amount', 100))));
    raise exception 'debió fallar pago';
  exception when sqlstate 'P0001' then assert sqlerrm like 'Falta cobrar%', sqlerrm; end;
  select stock into st from products where id = i.prod; assert st = -500, 'tras 3 ventas ' || st; -- 1000-3*500: venta real aceptada aunque quede negativa

  -- anular: cajero no puede; admin sí; reintento no duplica
  begin
    perform void_sale(jsonb_build_object('sale_id', 'eeeeeeee-0000-0000-0000-000000000001', 'user_id', i.caja, 'reason', 'x'));
    raise exception 'debió fallar permiso';
  exception when sqlstate 'P0001' then assert sqlerrm like 'No tienes permiso%'; end;
  begin
    perform void_sale(jsonb_build_object('sale_id', 'eeeeeeee-0000-0000-0000-000000000001', 'user_id', i.admin, 'reason', ' '));
    raise exception 'debió pedir motivo';
  exception when sqlstate 'P0001' then null; end;
  perform void_sale(jsonb_build_object('sale_id', 'eeeeeeee-0000-0000-0000-000000000001', 'user_id', i.admin, 'reason', 'Devolución'));
  perform void_sale(jsonb_build_object('sale_id', 'eeeeeeee-0000-0000-0000-000000000001', 'user_id', i.admin, 'reason', 'Devolución'));
  select stock into st from products where id = i.prod; assert st = 0, 'tras anular ' || st;

  -- entrada de mercancía
  perform receive_goods(jsonb_build_object('id', 'ffffffff-0000-0000-0000-000000000001', 'at', now(), 'user_id', i.alm,
    'supplier', 'Dart', 'invoice', 'B0100000123', 'update_cost', true,
    'lines', jsonb_build_array(jsonb_build_object('product_id', i.prod, 'units', 2000, 'cost', 0.60))));
  perform receive_goods(jsonb_build_object('id', 'ffffffff-0000-0000-0000-000000000001', 'at', now(), 'user_id', i.alm,
    'supplier', 'Dart', 'invoice', 'B0100000123', 'update_cost', true,
    'lines', jsonb_build_array(jsonb_build_object('product_id', i.prod, 'units', 2000, 'cost', 0.60))));
  select stock into st from products where id = i.prod; assert st = 2000, 'tras entrada ' || st;
  assert (select cost from products where id = i.prod) = 0.60;
  begin
    perform receive_goods(jsonb_build_object('id', 'ffffffff-0000-0000-0000-000000000002', 'at', now(), 'user_id', i.alm,
      'supplier', 'Dart', 'invoice', 'B0100000123', 'update_cost', false, 'lines', '[]'::jsonb));
    raise exception 'debió fallar factura repetida';
  exception when sqlstate 'P0001' then assert sqlerrm like '%ya fue registrada'; end;
  begin
    perform receive_goods(jsonb_build_object('id', 'ffffffff-0000-0000-0000-000000000003', 'at', now(), 'user_id', i.caja,
      'supplier', 'X', 'invoice', '1', 'update_cost', false, 'lines', '[]'::jsonb));
    raise exception 'cajero no recibe';
  exception when sqlstate 'P0001' then null; end;

  -- ajuste
  begin
    perform adjust_stock(jsonb_build_object('id', '99999999-0000-0000-0000-000000000001', 'user_id', i.alm, 'product_id', i.prod, 'qty', -10, 'reason', ''));
    raise exception 'debió pedir motivo';
  exception when sqlstate 'P0001' then null; end;
  perform adjust_stock(jsonb_build_object('id', '99999999-0000-0000-0000-000000000001', 'user_id', i.alm, 'product_id', i.prod, 'qty', -10, 'reason', 'Daño', 'at', now()));
  perform adjust_stock(jsonb_build_object('id', '99999999-0000-0000-0000-000000000001', 'user_id', i.alm, 'product_id', i.prod, 'qty', -10, 'reason', 'Daño', 'at', now()));
  select stock into st from products where id = i.prod; assert st = 1990, 'tras ajuste ' || st;

  -- almacén no cambia precios al editar; admin sí
  begin
    perform save_product(jsonb_build_object('user_id', i.alm,
      'product', jsonb_build_object('id', i.prod, 'code', '7460123400128', 'name', 'Vaso foam 8 oz', 'category', 'desechables',
        'supplier', 'Dart', 'cost', 0.60, 'price_retail', 0.99, 'price_wholesale', 0.70, 'wholesale_min_units', 500, 'min_stock', 100),
      'presentations', jsonb_build_array(jsonb_build_object('id', 'dddddddd-0000-0000-0000-000000000001', 'label', 'Unidad', 'units', 1))));
    raise exception 'almacén cambió precio';
  exception when sqlstate 'P0001' then assert sqlerrm like 'Solo el administrador%'; end;
  perform save_product(jsonb_build_object('user_id', i.admin,
    'product', jsonb_build_object('id', i.prod, 'code', '7460123400128', 'name', 'Vaso foam 8 oz', 'category', 'desechables',
      'supplier', 'Dart', 'cost', 0.60, 'price_retail', 0.99, 'price_wholesale', 0.70, 'wholesale_min_units', 500, 'min_stock', 100),
    'presentations', jsonb_build_array(jsonb_build_object('id', 'dddddddd-0000-0000-0000-000000000001', 'label', 'Unidad', 'units', 1))));
  assert (select price_retail from products where id = i.prod) = 0.99;
  assert (select stock from products where id = i.prod) = 1990, 'editar no toca existencia';
  select count(*) into n from presentations where product_id = i.prod; assert n = 1, 'presentaciones reemplazadas';

  -- kardex completo
  select count(*) into n from stock_movements where product_id = i.prod; assert n = 7, 'movimientos ' || n;
  raise notice 'TODAS LAS PRUEBAS PASARON';
end $$;

-- El equipo no puede escribir directo en las tablas
do $$ begin
  update products set stock = 999999;
  raise exception 'escritura directa permitida';
exception when insufficient_privilege then raise notice 'escritura directa bloqueada: OK'; end $$;

-- Un equipo no registrado no ve datos ni puede vender
select set_config('request.jwt.claim.sub', '12345678-0000-0000-0000-000000000000', false);
select 'equipo no registrado ve productos' as check, count(*) = 0 as pass from products;
do $$ begin
  perform open_session('{"id":"cccccccc-0000-0000-0000-000000000009","user_id":"00000000-0000-0000-0000-000000000000","opened_at":"2026-01-01","opening_amount":0}');
  raise exception 'equipo no registrado pudo operar';
exception when sqlstate 'P0001' then raise notice 'equipo no registrado bloqueado: %', sqlerrm; end $$;
-- Un equipo no puede crear personas
do $$ begin
  perform create_staff('Hacker', 'admin', '9999');
  raise exception 'pudo crear personal';
exception when insufficient_privilege then raise notice 'crear personal desde equipo bloqueado: OK'; end $$;
reset role;
select type, qty, stock_after, ref, reason from stock_movements order by at, stock_after;
