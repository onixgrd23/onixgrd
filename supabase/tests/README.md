Pruebas de la base de datos en un Postgres 16 local (no en Supabase).

```bash
createdb plastisof
psql -d plastisof -f supabase/tests/00_stub_supabase.sql   # simula roles y auth.uid() de Supabase
psql -d plastisof -f supabase/schema.sql
psql -d plastisof -f supabase/tests/01_pruebas.sql          # debe imprimir "TODAS LAS PRUEBAS PASARON"
```

Prueba de contrato app ↔ servidor: genera cada operación exactamente como la app (venta con NCF,
entrada, ajuste, anulación, cierre, producto nuevo), la ejecuta en esa base y compara lo que vuelve.

```bash
PG_CONTRACT=1 PGDATABASE=plastisof npm test
```
