-- =====================================================================
-- PLASTISOF — base de datos en línea (Supabase / Postgres)
-- Cómo usarlo: Supabase → SQL Editor → pegar todo este archivo → Run.
-- Después correr supabase/setup.sql con los datos de tu negocio.
--
-- Modelo:
--  * Cada EQUIPO (PC de caja, tablet, celular de almacén) entra una sola vez con
--    una cuenta de Supabase Auth creada por el dueño y registrada en `devices`.
--  * Cada PERSONA entra en el equipo con su PIN de 4 dígitos (tabla `staff`).
--  * Las existencias SOLO cambian dentro de las funciones de abajo, en una
--    transacción, y cada cambio deja su fila en `stock_movements` (kardex).
--  * Todas las funciones reciben el id generado en el equipo: si una operación
--    hecha sin conexión se envía dos veces, se registra una sola vez.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Tipos ----------
do $$ begin create type staff_role as enum ('cajero', 'almacen', 'admin'); exception when duplicate_object then null; end $$;
do $$ begin create type product_category as enum ('desechables', 'empaques', 'ecologica', 'higiene'); exception when duplicate_object then null; end $$;
do $$ begin create type movement_type as enum ('entrada', 'venta', 'devolucion', 'anulacion', 'ajuste'); exception when duplicate_object then null; end $$;
do $$ begin create type payment_method as enum ('efectivo', 'tarjeta', 'transferencia'); exception when duplicate_object then null; end $$;

-- ---------- Tablas ----------
create table if not exists devices (
  id uuid primary key,                 -- = auth.users.id de la cuenta del equipo
  code text not null unique check (code ~ '^[A-Z0-9]{1,4}$'),  -- C1, C2, ALM… prefijo de los números de venta
  name text not null
);

create table if not exists staff (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  role staff_role not null,
  salt text not null default encode(gen_random_bytes(8), 'hex'),
  pin_hash text not null,              -- sha256(salt || ':' || pin) en hex; se verifica en el equipo
  active boolean not null default true
);

create table if not exists products (
  id uuid primary key,
  code text unique,
  name text not null,
  category product_category not null,
  supplier text not null default '',
  cost numeric(12,2) not null default 0 check (cost >= 0),                       -- por unidad
  price_retail numeric(12,2) not null default 0 check (price_retail >= 0),       -- por unidad, sin ITBIS
  price_wholesale numeric(12,2) not null default 0 check (price_wholesale >= 0), -- por unidad, sin ITBIS
  wholesale_min_units int not null default 0,
  min_stock int not null default 0,
  stock int not null default 0,        -- en unidades; solo lo cambian las funciones
  image_url text,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists presentations (
  id uuid primary key,
  product_id uuid not null references products on delete cascade,
  label text not null,
  units int not null check (units >= 1),
  sort int not null default 0
);
create index if not exists presentations_product on presentations (product_id, sort);

create table if not exists cash_sessions (
  id uuid primary key,
  cashier_id uuid not null references staff,
  device_code text not null,
  opened_at timestamptz not null,
  opening_amount numeric(12,2) not null,
  closed_at timestamptz,
  counted_cash numeric(12,2)
);

-- Secuencias de comprobantes fiscales autorizadas por la DGII.
create table if not exists ncf_sequences (
  type text primary key check (type in ('B01', 'B02')),
  next_number int not null,
  last_number int not null             -- último número autorizado
);

create table if not exists sales (
  id uuid primary key,
  device_code text not null,
  number int not null,                 -- consecutivo por equipo: C1-1001, C2-1001…
  at timestamptz not null,
  cashier_id uuid not null references staff,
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
  voided_by uuid references staff,
  synced_at timestamptz not null default now(),
  unique (device_code, number)
);
create index if not exists sales_at on sales (at desc);

create table if not exists sale_lines (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales on delete cascade,
  key text not null,
  product_id uuid not null references products,
  presentation_id uuid,
  name text not null,
  presentation_label text not null,
  units_per int not null,
  qty int not null check (qty > 0),
  total_units int not null,
  unit_price numeric(12,2) not null,
  retail_unit_price numeric(12,2) not null,
  wholesale_applied boolean not null default false,
  subtotal numeric(12,2) not null
);
create index if not exists sale_lines_sale on sale_lines (sale_id);

create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references sales on delete cascade,
  method payment_method not null,
  amount numeric(12,2) not null
);

create table if not exists goods_receipts (
  id uuid primary key,
  at timestamptz not null,
  user_id uuid not null references staff,
  supplier text not null,
  invoice text not null,
  unique (supplier, invoice)
);

create table if not exists goods_receipt_lines (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references goods_receipts on delete cascade,
  product_id uuid not null references products,
  units int not null check (units > 0),
  cost numeric(12,2) not null
);

create table if not exists stock_movements (
  id uuid primary key default gen_random_uuid(),
  op_id uuid unique,                   -- id de la operación en el equipo (ajustes)
  product_id uuid not null references products,
  at timestamptz not null default now(),
  user_id uuid not null references staff,
  type movement_type not null,
  qty int not null,                    -- con signo
  stock_after int not null,
  ref text,
  reason text,
  sale_id uuid references sales,
  receipt_id uuid references goods_receipts
);
create index if not exists stock_movements_product on stock_movements (product_id, at desc);
create index if not exists stock_movements_at on stock_movements (at desc);

-- ---------- Ayudantes ----------
create or replace function _device() returns devices
language plpgsql stable security definer set search_path = public as $$
declare d devices;
begin
  select * into d from devices where id = auth.uid();
  if not found then raise exception 'Este equipo no está registrado en PLASTISOF' using errcode = 'P0001'; end if;
  return d;
end $$;

create or replace function _staff(p_user uuid, p_roles staff_role[]) returns staff
language plpgsql stable security definer set search_path = public as $$
declare s staff;
begin
  select * into s from staff where id = p_user and active;
  if not found then raise exception 'Usuario no válido' using errcode = 'P0001'; end if;
  if not (s.role = any(p_roles)) then raise exception 'No tienes permiso para esta operación' using errcode = 'P0001'; end if;
  return s;
end $$;

create or replace function _move_stock(p_product uuid, p_qty int, p_type movement_type, p_user uuid, p_at timestamptz,
  p_ref text, p_reason text, p_sale uuid default null, p_receipt uuid default null, p_op uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_after int;
begin
  update products set stock = stock + p_qty, updated_at = now() where id = p_product returning stock into v_after;
  if not found then raise exception 'Producto no encontrado' using errcode = 'P0001'; end if;
  insert into stock_movements (op_id, product_id, at, user_id, type, qty, stock_after, ref, reason, sale_id, receipt_id)
  values (p_op, p_product, coalesce(p_at, now()), p_user, p_type, p_qty, v_after, p_ref, p_reason, p_sale, p_receipt);
end $$;

-- ---------- Caja ----------
create or replace function open_session(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare d devices := _device();
begin
  perform _staff((p->>'user_id')::uuid, array['cajero', 'admin']::staff_role[]);
  insert into cash_sessions (id, cashier_id, device_code, opened_at, opening_amount)
  values ((p->>'id')::uuid, (p->>'user_id')::uuid, d.code, (p->>'opened_at')::timestamptz, (p->>'opening_amount')::numeric)
  on conflict (id) do nothing;
end $$;

create or replace function close_session(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _device();
  perform _staff((p->>'user_id')::uuid, array['cajero', 'admin']::staff_role[]);
  update cash_sessions set closed_at = (p->>'closed_at')::timestamptz, counted_cash = (p->>'counted_cash')::numeric
  where id = (p->>'id')::uuid and closed_at is null;
end $$;

-- Registrar venta: venta, líneas, pagos y descuento de existencias, todo o nada.
-- Una venta que ya ocurrió en el mostrador (por ejemplo sin conexión) se acepta aunque la
-- existencia quede negativa: el control de existencia se hace en la caja antes de cobrar.
-- Devuelve {id, ncf}.
create or replace function register_sale(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d devices := _device();
  v_id uuid := (p->>'id')::uuid;
  v_sale sales;
  v_number int;
  v_ncf text;
  v_type text := nullif(p->>'ncf_type', '');
  v_seq ncf_sequences;
  l jsonb;
  v_sub numeric := 0;
  v_disc numeric := coalesce((p->>'discount')::numeric, 0);
  v_paid numeric;
  v_total numeric;
begin
  select * into v_sale from sales where id = v_id;
  if found then return jsonb_build_object('id', v_sale.id, 'ncf', v_sale.ncf, 'number', v_sale.number); end if;

  perform _staff((p->>'user_id')::uuid, array['cajero', 'admin']::staff_role[]);
  if jsonb_array_length(coalesce(p->'lines', '[]'::jsonb)) = 0 then raise exception 'El ticket está vacío' using errcode = 'P0001'; end if;

  select coalesce(sum((x->>'subtotal')::numeric), 0) into v_sub from jsonb_array_elements(p->'lines') x;
  v_disc := least(greatest(v_disc, 0), v_sub);
  v_total := round((v_sub - v_disc) * 1.18, 2);
  select coalesce(sum((x->>'amount')::numeric), 0) into v_paid from jsonb_array_elements(p->'payments') x;
  if v_paid + 0.004 < v_total then raise exception 'Falta cobrar %', v_total - v_paid using errcode = 'P0001'; end if;

  if v_type is not null then
    select * into v_seq from ncf_sequences where type = v_type for update;
    if not found or v_seq.next_number > v_seq.last_number then
      raise exception 'No quedan comprobantes % autorizados. Solicita una nueva secuencia a la DGII.', v_type using errcode = 'P0001';
    end if;
    v_ncf := v_type || lpad(v_seq.next_number::text, 8, '0');
    update ncf_sequences set next_number = next_number + 1 where type = v_type;
  end if;

  -- Número: el del equipo; si choca (por ejemplo, equipo reinstalado), se toma el siguiente libre.
  v_number := (p->>'number')::int;
  if exists (select 1 from sales where device_code = d.code and number = v_number) then
    select coalesce(max(number), 1000) + 1 into v_number from sales where device_code = d.code;
  end if;

  insert into sales (id, device_code, number, at, cashier_id, session_id, mode, customer, subtotal, discount, itbis, total,
                     change, ncf, receipt)
  values (v_id, d.code, v_number, (p->>'at')::timestamptz, (p->>'user_id')::uuid, (p->>'session_id')::uuid, p->>'mode',
          nullif(p->>'customer', ''), v_sub, v_disc, round((v_sub - v_disc) * 0.18, 2), v_total,
          round(greatest(v_paid - v_total, 0), 2), v_ncf, coalesce(p->>'receipt', 'impreso'))
  returning * into v_sale;

  for l in select * from jsonb_array_elements(p->'lines') loop
    insert into sale_lines (sale_id, key, product_id, presentation_id, name, presentation_label, units_per, qty, total_units,
                            unit_price, retail_unit_price, wholesale_applied, subtotal)
    values (v_id, l->>'key', (l->>'product_id')::uuid, nullif(l->>'presentation_id', '')::uuid, l->>'name', l->>'presentation_label',
            (l->>'units_per')::int, (l->>'qty')::int, (l->>'qty')::int * (l->>'units_per')::int,
            (l->>'unit_price')::numeric, (l->>'retail_unit_price')::numeric, (l->>'wholesale_applied')::boolean, (l->>'subtotal')::numeric);
    perform _move_stock((l->>'product_id')::uuid, -((l->>'qty')::int * (l->>'units_per')::int), 'venta',
                        (p->>'user_id')::uuid, v_sale.at, 'Venta ' || d.code || '-' || v_number, null, v_id);
  end loop;

  insert into payments (sale_id, method, amount)
  select v_id, (x->>'method')::payment_method, (x->>'amount')::numeric
  from jsonb_array_elements(p->'payments') x where (x->>'amount')::numeric > 0;

  return jsonb_build_object('id', v_id, 'ncf', v_ncf, 'number', v_number);
end $$;

-- Anular venta: solo administrador, con motivo; devuelve la mercancía.
create or replace function void_sale(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_sale sales; r record; v_user uuid := (p->>'user_id')::uuid; v_reason text := trim(coalesce(p->>'reason', ''));
begin
  perform _device();
  perform _staff(v_user, array['admin']::staff_role[]);
  if v_reason = '' then raise exception 'El motivo es obligatorio' using errcode = 'P0001'; end if;
  select * into v_sale from sales where id = (p->>'sale_id')::uuid for update;
  if not found then raise exception 'Venta no encontrada' using errcode = 'P0001'; end if;
  if v_sale.status = 'anulada' then return; end if;      -- ya aplicada (reintento)
  update sales set status = 'anulada', void_reason = v_reason, voided_by = v_user where id = v_sale.id;
  for r in select product_id, total_units from sale_lines where sale_id = v_sale.id loop
    perform _move_stock(r.product_id, r.total_units, 'anulacion', v_user, coalesce((p->>'at')::timestamptz, now()),
                        'Venta ' || v_sale.device_code || '-' || v_sale.number, v_reason, v_sale.id);
  end loop;
end $$;

-- ---------- Inventario ----------
create or replace function receive_goods(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid := (p->>'id')::uuid; v_user uuid := (p->>'user_id')::uuid; l jsonb; v_at timestamptz := (p->>'at')::timestamptz;
begin
  perform _device();
  perform _staff(v_user, array['almacen', 'admin']::staff_role[]);
  if exists (select 1 from goods_receipts where id = v_id) then return; end if;
  if exists (select 1 from goods_receipts where supplier = trim(p->>'supplier') and invoice = trim(p->>'invoice')) then
    raise exception 'La factura % de % ya fue registrada', trim(p->>'invoice'), trim(p->>'supplier') using errcode = 'P0001';
  end if;
  insert into goods_receipts (id, at, user_id, supplier, invoice) values (v_id, v_at, v_user, trim(p->>'supplier'), trim(p->>'invoice'));
  for l in select * from jsonb_array_elements(p->'lines') loop
    insert into goods_receipt_lines (receipt_id, product_id, units, cost)
    values (v_id, (l->>'product_id')::uuid, (l->>'units')::int, (l->>'cost')::numeric);
    perform _move_stock((l->>'product_id')::uuid, (l->>'units')::int, 'entrada', v_user, v_at,
                        'Factura ' || trim(p->>'invoice'), trim(p->>'supplier'), null, v_id);
    if (p->>'update_cost')::boolean and (l->>'cost')::numeric > 0 then
      update products set cost = (l->>'cost')::numeric, updated_at = now() where id = (l->>'product_id')::uuid;
    end if;
  end loop;
end $$;

-- Ajuste por conteo, daño o pérdida: se envía la diferencia (qty con signo) y el motivo.
create or replace function adjust_stock(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_user uuid := (p->>'user_id')::uuid;
begin
  perform _device();
  perform _staff(v_user, array['almacen', 'admin']::staff_role[]);
  if trim(coalesce(p->>'reason', '')) = '' then raise exception 'El motivo del ajuste es obligatorio' using errcode = 'P0001'; end if;
  if exists (select 1 from stock_movements where op_id = (p->>'id')::uuid) then return; end if;
  perform _move_stock((p->>'product_id')::uuid, (p->>'qty')::int, 'ajuste', v_user, (p->>'at')::timestamptz,
                      null, trim(p->>'reason'), null, null, (p->>'id')::uuid);
end $$;

-- Crear o editar producto (la existencia no se edita aquí). Precios y costo: solo administrador
-- al editar; al crear también puede el almacén.
create or replace function save_product(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_user staff;
  x jsonb := p->'product';
  v_id uuid := (x->>'id')::uuid;
  v_old products;
  v_initial int := coalesce((p->>'initial_stock')::int, 0);
  pr jsonb;
  i int := 0;
begin
  perform _device();
  v_user := _staff((p->>'user_id')::uuid, array['almacen', 'admin']::staff_role[]);
  if trim(coalesce(x->>'name', '')) = '' then raise exception 'El nombre es obligatorio' using errcode = 'P0001'; end if;
  if exists (select 1 from products where code = nullif(trim(x->>'code'), '') and id <> v_id) then
    raise exception 'Ya existe un producto con el código %', x->>'code' using errcode = 'P0001';
  end if;
  select * into v_old from products where id = v_id for update;
  if found then
    if v_user.role <> 'admin' and (v_old.cost <> (x->>'cost')::numeric or v_old.price_retail <> (x->>'price_retail')::numeric
        or v_old.price_wholesale <> (x->>'price_wholesale')::numeric or v_old.wholesale_min_units <> (x->>'wholesale_min_units')::int) then
      raise exception 'Solo el administrador puede cambiar precios' using errcode = 'P0001';
    end if;
    update products set code = nullif(trim(x->>'code'), ''), name = trim(x->>'name'), category = (x->>'category')::product_category,
      supplier = coalesce(x->>'supplier', ''), cost = (x->>'cost')::numeric, price_retail = (x->>'price_retail')::numeric,
      price_wholesale = (x->>'price_wholesale')::numeric, wholesale_min_units = (x->>'wholesale_min_units')::int,
      min_stock = (x->>'min_stock')::int, image_url = nullif(x->>'image_url', ''), active = coalesce((x->>'active')::boolean, true),
      updated_at = now()
    where id = v_id;
  else
    insert into products (id, code, name, category, supplier, cost, price_retail, price_wholesale, wholesale_min_units, min_stock, image_url, active)
    values (v_id, nullif(trim(x->>'code'), ''), trim(x->>'name'), (x->>'category')::product_category, coalesce(x->>'supplier', ''),
            (x->>'cost')::numeric, (x->>'price_retail')::numeric, (x->>'price_wholesale')::numeric, (x->>'wholesale_min_units')::int,
            (x->>'min_stock')::int, nullif(x->>'image_url', ''), true);
    if v_initial > 0 then
      perform _move_stock(v_id, v_initial, 'entrada', v_user.id, now(), null, 'Existencia inicial');
    end if;
  end if;
  -- Presentaciones: se reemplazan por las enviadas.
  delete from presentations where product_id = v_id and id not in (select (e->>'id')::uuid from jsonb_array_elements(p->'presentations') e);
  for pr in select * from jsonb_array_elements(p->'presentations') loop
    insert into presentations (id, product_id, label, units, sort) values ((pr->>'id')::uuid, v_id, pr->>'label', (pr->>'units')::int, i)
    on conflict (id) do update set label = excluded.label, units = excluded.units, sort = excluded.sort;
    i := i + 1;
  end loop;
end $$;

-- ---------- Administración (se usan desde el SQL Editor, no desde los equipos) ----------
create or replace function create_staff(p_name text, p_role staff_role, p_pin text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_salt text := encode(gen_random_bytes(8), 'hex'); v_id uuid;
begin
  if p_pin !~ '^\d{4}$' then raise exception 'El PIN debe tener 4 dígitos'; end if;
  insert into staff (name, role, salt, pin_hash) values (p_name, p_role, v_salt, encode(digest(v_salt || ':' || p_pin, 'sha256'), 'hex'))
  returning id into v_id;
  return v_id;
end $$;

create or replace function set_staff_pin(p_staff uuid, p_pin text) returns void
language plpgsql security definer set search_path = public as $$
declare v_salt text := encode(gen_random_bytes(8), 'hex');
begin
  if p_pin !~ '^\d{4}$' then raise exception 'El PIN debe tener 4 dígitos'; end if;
  update staff set salt = v_salt, pin_hash = encode(digest(v_salt || ':' || p_pin, 'sha256'), 'hex') where id = p_staff;
end $$;

-- ---------- Seguridad ----------
-- Solo los equipos registrados leen; nadie escribe directo en las tablas: todo pasa por las funciones.
create or replace function is_device() returns boolean
language sql stable security definer set search_path = public as $$ select exists (select 1 from devices where id = auth.uid()) $$;

do $$
declare t text;
begin
  foreach t in array array['devices','staff','products','presentations','cash_sessions','ncf_sequences','sales','sale_lines',
                           'payments','goods_receipts','goods_receipt_lines','stock_movements'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "equipos leen" on %I', t);
    execute format('create policy "equipos leen" on %I for select to authenticated using (is_device())', t);
    execute format('revoke insert, update, delete on %I from anon, authenticated', t);
  end loop;
end $$;

revoke execute on function create_staff(text, staff_role, text), set_staff_pin(uuid, text),
  _move_stock(uuid, int, movement_type, uuid, timestamptz, text, text, uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function open_session(jsonb), close_session(jsonb), register_sale(jsonb), void_sale(jsonb),
  receive_goods(jsonb), adjust_stock(jsonb), save_product(jsonb) from public, anon;
grant execute on function open_session(jsonb), close_session(jsonb), register_sale(jsonb), void_sale(jsonb),
  receive_goods(jsonb), adjust_stock(jsonb), save_product(jsonb), is_device() to authenticated;

-- ---------- Tiempo real ----------
-- La caja y el inventario reciben los cambios de existencia al instante.
do $$ begin
  alter publication supabase_realtime add table products;
exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table sales;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- ---------- Fotos de productos ----------
-- Espacio público "productos" en Supabase Storage: cualquiera con el enlace ve la foto
-- (se muestran en la caja y en el catálogo), solo los equipos registrados pueden subir.
do $$ begin
  if to_regclass('storage.buckets') is null then return; end if;   -- Postgres sin Supabase (pruebas)
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('productos', 'productos', true, 2097152, array['image/webp', 'image/jpeg', 'image/png'])
  on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  drop policy if exists "equipos suben fotos" on storage.objects;
  create policy "equipos suben fotos" on storage.objects for insert to authenticated
    with check (bucket_id = 'productos' and public.is_device());
  drop policy if exists "equipos reemplazan fotos" on storage.objects;
  create policy "equipos reemplazan fotos" on storage.objects for update to authenticated
    using (bucket_id = 'productos' and public.is_device());
  drop policy if exists "equipos borran fotos" on storage.objects;
  create policy "equipos borran fotos" on storage.objects for delete to authenticated
    using (bucket_id = 'productos' and public.is_device());
end $$;
