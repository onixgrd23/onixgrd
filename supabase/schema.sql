-- PLASTISOF — esquema de base de datos para Supabase (Postgres).
-- Paso 2 del proyecto: hoy la app guarda los datos en el equipo (src/data/StoreProvider.tsx);
-- este esquema es el destino para compartir existencias en tiempo real entre caja, almacén y administración.
-- Regla central: las existencias SOLO cambian dentro de las funciones de abajo, en una transacción,
-- y cada cambio deja su fila en stock_movements (kardex).

create extension if not exists pgcrypto;

create type role as enum ('cajero', 'almacen', 'admin');
create type category as enum ('desechables', 'empaques', 'ecologica', 'higiene');
create type movement_type as enum ('entrada', 'venta', 'devolucion', 'anulacion', 'ajuste');
create type payment_method as enum ('efectivo', 'tarjeta', 'transferencia');

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null,
  role role not null default 'cajero',
  pin_hash text not null,           -- crypt(pin, gen_salt('bf'))
  active boolean not null default true
);

create table products (
  id uuid primary key default gen_random_uuid(),
  code text unique,
  name text not null,
  category category not null,
  supplier text,
  cost numeric(12,2) not null default 0,             -- por unidad
  price_retail numeric(12,2) not null default 0,     -- por unidad, sin ITBIS
  price_wholesale numeric(12,2) not null default 0,  -- por unidad, sin ITBIS
  wholesale_min_units int not null default 0,
  min_stock int not null default 0,
  stock int not null default 0,                      -- en unidades; no se edita directo
  image_url text,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table presentations (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products on delete cascade,
  label text not null,          -- Unidad, Paquete, Fardo…
  units int not null check (units >= 1),
  sort int not null default 0
);

create table cash_sessions (
  id uuid primary key default gen_random_uuid(),
  cashier_id uuid not null references profiles,
  opened_at timestamptz not null default now(),
  opening_amount numeric(12,2) not null,
  closed_at timestamptz,
  counted_cash numeric(12,2)
);

create sequence sale_number_seq start 1001;

create table sales (
  id uuid primary key default gen_random_uuid(),
  number int not null unique default nextval('sale_number_seq'),
  at timestamptz not null default now(),
  cashier_id uuid not null references profiles,
  session_id uuid not null references cash_sessions,
  mode text not null check (mode in ('detalle', 'mayor')),
  customer text,
  subtotal numeric(12,2) not null,
  discount numeric(12,2) not null default 0,
  itbis numeric(12,2) not null,
  total numeric(12,2) not null,
  change numeric(12,2) not null default 0,
  ncf text unique,
  receipt text not null default 'impreso',
  status text not null default 'completada' check (status in ('completada', 'anulada')),
  void_reason text,
  voided_by uuid references profiles,
  client_id uuid unique   -- id generado en el equipo: evita duplicar ventas hechas sin conexión al sincronizar
);

create table sale_lines (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales on delete cascade,
  product_id uuid not null references products,
  presentation_label text not null,
  units_per int not null,
  qty int not null check (qty > 0),
  total_units int not null,
  unit_price numeric(12,2) not null,
  wholesale_applied boolean not null default false,
  subtotal numeric(12,2) not null
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales on delete cascade,
  method payment_method not null,
  amount numeric(12,2) not null
);

create table goods_receipts (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  user_id uuid not null references profiles,
  supplier text not null,
  invoice text not null,
  unique (supplier, invoice)
);

create table goods_receipt_lines (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references goods_receipts on delete cascade,
  product_id uuid not null references products,
  units int not null check (units > 0),
  cost numeric(12,2) not null
);

create table stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products,
  at timestamptz not null default now(),
  user_id uuid not null references profiles,
  type movement_type not null,
  qty int not null,             -- con signo
  stock_after int not null,
  ref text,                     -- "Venta #1042", "Factura B0100000123"
  reason text,
  sale_id uuid references sales,
  receipt_id uuid references goods_receipts
);
create index on stock_movements (product_id, at desc);

-- Mueve existencia y registra el kardex. Uso interno de las funciones de abajo.
create or replace function _move_stock(p_product uuid, p_qty int, p_type movement_type, p_user uuid,
  p_ref text, p_reason text, p_sale uuid default null, p_receipt uuid default null)
returns void language plpgsql as $$
declare v_after int;
begin
  update products set stock = stock + p_qty, updated_at = now() where id = p_product returning stock into v_after;
  insert into stock_movements (product_id, user_id, type, qty, stock_after, ref, reason, sale_id, receipt_id)
  values (p_product, p_user, p_type, p_qty, v_after, p_ref, p_reason, p_sale, p_receipt);
end $$;

-- Registrar venta: la venta, sus líneas, pagos y el descuento de existencias, todo o nada.
-- p_lines: [{product_id, presentation_label, units_per, qty, unit_price, wholesale_applied, subtotal}]
create or replace function register_sale(p_session uuid, p_mode text, p_customer text, p_lines jsonb,
  p_payments jsonb, p_discount numeric, p_ncf text, p_receipt text, p_client_id uuid, p_allow_oversell boolean default false)
returns sales language plpgsql security definer as $$
declare
  v_user uuid := auth.uid();
  v_role role := (select role from profiles where id = v_user);
  v_sale sales;
  l jsonb;
  v_sub numeric := 0;
  v_paid numeric := 0;
  v_stock int;
begin
  -- Venta repetida al sincronizar: se devuelve la ya registrada.
  select * into v_sale from sales where client_id = p_client_id;
  if found then return v_sale; end if;

  if v_role not in ('cajero', 'admin') then raise exception 'Sin permiso para vender'; end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    select stock into v_stock from products where id = (l->>'product_id')::uuid for update;
    if (l->>'qty')::int * (l->>'units_per')::int > v_stock and not (p_allow_oversell and v_role = 'admin') then
      raise exception 'Solo quedan % unidades', v_stock;
    end if;
    v_sub := v_sub + (l->>'subtotal')::numeric;
  end loop;

  insert into sales (cashier_id, session_id, mode, customer, subtotal, discount, itbis, total, ncf, receipt, client_id)
  values (v_user, p_session, p_mode, p_customer, v_sub, p_discount,
          round((v_sub - p_discount) * 0.18, 2), round((v_sub - p_discount) * 1.18, 2), p_ncf, p_receipt, p_client_id)
  returning * into v_sale;

  for l in select * from jsonb_array_elements(p_lines) loop
    insert into sale_lines (sale_id, product_id, presentation_label, units_per, qty, total_units, unit_price, wholesale_applied, subtotal)
    values (v_sale.id, (l->>'product_id')::uuid, l->>'presentation_label', (l->>'units_per')::int, (l->>'qty')::int,
            (l->>'qty')::int * (l->>'units_per')::int, (l->>'unit_price')::numeric, (l->>'wholesale_applied')::boolean, (l->>'subtotal')::numeric);
    perform _move_stock((l->>'product_id')::uuid, -((l->>'qty')::int * (l->>'units_per')::int), 'venta', v_user, 'Venta #' || v_sale.number, null, v_sale.id);
  end loop;

  insert into payments (sale_id, method, amount)
  select v_sale.id, (p->>'method')::payment_method, (p->>'amount')::numeric from jsonb_array_elements(p_payments) p;
  select coalesce(sum(amount), 0) into v_paid from payments where sale_id = v_sale.id;
  if v_paid < v_sale.total then raise exception 'Falta cobrar %', v_sale.total - v_paid; end if;
  update sales set change = v_paid - v_sale.total where id = v_sale.id returning * into v_sale;
  return v_sale;
end $$;

-- Anular venta: solo administrador, con motivo; devuelve la mercancía.
create or replace function void_sale(p_sale uuid, p_reason text)
returns void language plpgsql security definer as $$
declare v_user uuid := auth.uid(); r record; v_number int;
begin
  if (select role from profiles where id = v_user) <> 'admin' then raise exception 'Solo el administrador puede anular'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'El motivo es obligatorio'; end if;
  update sales set status = 'anulada', void_reason = p_reason, voided_by = v_user
  where id = p_sale and status = 'completada' returning number into v_number;
  if not found then raise exception 'Venta no encontrada o ya anulada'; end if;
  for r in select product_id, total_units from sale_lines where sale_id = p_sale loop
    perform _move_stock(r.product_id, r.total_units, 'anulacion', v_user, 'Venta #' || v_number, p_reason, p_sale);
  end loop;
end $$;

-- Entrada de mercancía: suma existencias y opcionalmente actualiza el costo.
create or replace function receive_goods(p_supplier text, p_invoice text, p_lines jsonb, p_update_cost boolean)
returns uuid language plpgsql security definer as $$
declare v_user uuid := auth.uid(); v_id uuid; l jsonb;
begin
  if (select role from profiles where id = v_user) not in ('almacen', 'admin') then raise exception 'Sin permiso'; end if;
  insert into goods_receipts (user_id, supplier, invoice) values (v_user, p_supplier, p_invoice) returning id into v_id;
  for l in select * from jsonb_array_elements(p_lines) loop
    insert into goods_receipt_lines (receipt_id, product_id, units, cost) values (v_id, (l->>'product_id')::uuid, (l->>'units')::int, (l->>'cost')::numeric);
    perform _move_stock((l->>'product_id')::uuid, (l->>'units')::int, 'entrada', v_user, 'Factura ' || p_invoice, p_supplier, null, v_id);
    if p_update_cost then update products set cost = (l->>'cost')::numeric where id = (l->>'product_id')::uuid; end if;
  end loop;
  return v_id;
end $$;

-- Ajuste por conteo, daño o pérdida: motivo obligatorio.
create or replace function adjust_stock(p_product uuid, p_counted int, p_reason text)
returns void language plpgsql security definer as $$
declare v_user uuid := auth.uid(); v_stock int;
begin
  if (select role from profiles where id = v_user) not in ('almacen', 'admin') then raise exception 'Sin permiso'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'El motivo es obligatorio'; end if;
  select stock into v_stock from products where id = p_product for update;
  perform _move_stock(p_product, p_counted - v_stock, 'ajuste', v_user, null, p_reason);
end $$;

-- Seguridad: todos los usuarios con sesión leen; nadie escribe existencias directo (solo vía funciones).
alter table products enable row level security;
alter table presentations enable row level security;
alter table sales enable row level security;
alter table sale_lines enable row level security;
alter table payments enable row level security;
alter table stock_movements enable row level security;
alter table goods_receipts enable row level security;
alter table goods_receipt_lines enable row level security;
alter table cash_sessions enable row level security;
alter table profiles enable row level security;

create policy "leer" on products for select to authenticated using (true);
create policy "leer" on presentations for select to authenticated using (true);
create policy "leer" on sales for select to authenticated using (true);
create policy "leer" on sale_lines for select to authenticated using (true);
create policy "leer" on payments for select to authenticated using (true);
create policy "leer" on stock_movements for select to authenticated using (true);
create policy "leer" on goods_receipts for select to authenticated using (true);
create policy "leer" on goods_receipt_lines for select to authenticated using (true);
create policy "leer" on cash_sessions for select to authenticated using (true);
create policy "leer" on profiles for select to authenticated using (true);
-- Ficha de producto (sin tocar stock): almacén y administrador. Precios: solo administrador (validar en la app y con un trigger).
create policy "editar productos" on products for update to authenticated
  using ((select role from profiles where id = auth.uid()) in ('almacen', 'admin'));
create policy "crear productos" on products for insert to authenticated
  with check ((select role from profiles where id = auth.uid()) in ('almacen', 'admin') and stock = 0);

-- Tiempo real: la caja y el inventario ven los cambios de existencia al instante.
alter publication supabase_realtime add table products;
