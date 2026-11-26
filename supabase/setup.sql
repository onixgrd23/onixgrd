-- =====================================================================
-- PLASTISOF — datos iniciales. Correr UNA vez después de schema.sql,
-- cambiando los valores marcados con  <-- CAMBIAR
-- =====================================================================

-- 1) Personas que usan el sistema (nombre, perfil, PIN de 4 dígitos).
--    Perfiles: 'admin' (dueño), 'cajero', 'almacen'.
select create_staff('Administrador', 'admin', '0000');   -- <-- CAMBIAR nombre y PIN
select create_staff('Cajero 1', 'cajero', '1111');        -- <-- CAMBIAR
select create_staff('Almacén', 'almacen', '2222');        -- <-- CAMBIAR

-- 2) Equipos. Primero crea una cuenta por equipo en Supabase → Authentication → Users → Add user
--    (correo y contraseña, por ejemplo caja1@plastisof.do). Copia su "User UID" aquí:
insert into devices (id, code, name) values
  ('00000000-0000-0000-0000-000000000000', 'C1', 'Caja principal');      -- <-- CAMBIAR el UID
-- ('00000000-0000-0000-0000-000000000000', 'ALM', 'Celular almacén'),   -- más equipos

-- 3) Comprobantes fiscales (NCF) autorizados por la DGII. Si todavía no los tienes, omite esto:
--    el sistema avisará que no hay secuencia cuando se pida un NCF.
-- insert into ncf_sequences (type, next_number, last_number) values
--   ('B02', 1, 500),   -- consumidor final: desde B0200000001 hasta B0200000500
--   ('B01', 1, 100);   -- crédito fiscal
