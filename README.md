# PLASTISOF · Sistema de Inventario y Caja

Punto de venta e inventario conectados para PLASTISOF, distribuidora de desechables, empaques y artículos complementarios en La Vega, República Dominicana.

**Regla central:** cada producto que se vende en caja se descuenta solo del inventario. Caja e inventario leen y escriben la misma existencia: lo que entra suma, lo que se vende resta, y todo movimiento queda en el historial del producto (kardex).

## Qué hace hoy (versión 0.1)

| Módulo | Pantallas |
| --- | --- |
| Inicio | Inicio de sesión con usuario y PIN de 4 dígitos · Panel: ventas del día, número de ventas, existencia baja, últimas entradas |
| Caja | Apertura de caja · Venta: buscador y lector de código de barras, filtros por categoría, tarjetas con existencia, ticket con presentaciones (unidad, paquete, fardo), Detalle / Por mayor, precio mayor automático, descuento, ITBIS 18 %, ventas en espera · Cobro: efectivo con devuelta, tarjeta, transferencia o mixto, NCF B01/B02, recibo impreso (80 mm), por WhatsApp o ninguno · Cierre de caja (cuadre) · Ventas y anulación con PIN del administrador |
| Inventario | Lista de productos con filtros, estados y exportar a CSV · Ficha de producto con foto (subir, arrastrar, pegar o tomar con la cámara del celular), margen calculado y presentaciones · Ajuste de existencia con motivo obligatorio · Entrada de mercancía por factura · Historial de movimientos (kardex) |

Perfiles, como pide el brief:

- **Cajero:** vende, cobra, imprime, consulta existencias. No cambia precios ni ajusta inventario.
- **Almacén:** recibe mercancía, ajusta existencias, registra productos. No anula ventas.
- **Administrador:** todo.

Funciona en la computadora o tablet de caja, en escritorio y en el celular, desde el navegador. Tiene tema claro y oscuro.

### Datos de prueba

Al abrir por primera vez trae 18 productos de ejemplo y tres usuarios:

| Usuario | PIN |
| --- | --- |
| Administrador | 0000 |
| Ana (Caja) | 1111 |
| Luis (Almacén) | 2222 |

> Sin configurar nada, la app arranca en **modo de prueba**: los datos se guardan solo en el navegador de ese equipo. Para que la caja, el almacén y el celular compartan las mismas existencias, conecta la base de datos en línea (siguiente sección).

## Conectar la base de datos en línea (Supabase)

Con esto todos los equipos ven las mismas existencias al instante. Si se cae el internet, la caja sigue vendiendo: guarda las ventas en el equipo y las envía solas al volver la conexión, sin duplicarlas. El NCF sí necesita conexión, porque el número lo asigna el servidor.

**Cómo funciona el acceso:**
- **Equipos:** cada uno (PC de caja, tablet, celular de almacén) entra **una sola vez** con una cuenta creada por el dueño.
- **Personas:** cada una entra en el equipo con su **PIN de 4 dígitos**.

### 1. Crear el proyecto (una vez, unos 10 minutos)

1. **Crea el proyecto.** Entra a [supabase.com](https://supabase.com), crea una cuenta y un proyecto nuevo (plan gratis). Región sugerida: *East US*.
2. **Carga la base de datos.** En el menú **SQL Editor**, pega todo el contenido de [`supabase/schema.sql`](supabase/schema.sql) y pulsa **Run**.
3. **Crea las cuentas de los equipos.** En **Authentication → Users → Add user → Create new user**, crea una por equipo, con correo y contraseña. Por ejemplo `caja1@plastisof.do`. Marca *Auto Confirm User*. Copia el **User UID** de cada una.
4. **Agrega personas, equipos y NCF.** Abre [`supabase/setup.sql`](supabase/setup.sql) y cambia los nombres, los PIN y los UID de los equipos. Si ya tienes la secuencia de NCF de la DGII, agrégala ahí también. Pégalo en el **SQL Editor** y pulsa **Run**.
5. **Copia los datos de conexión.** En **Project Settings → API** copia la **Project URL** y la **anon public key**.

Las fotos de los productos se guardan en Supabase Storage, en un espacio público llamado `productos` que crea `schema.sql`. Si ya habías corrido `schema.sql` antes, córrelo otra vez: se puede repetir sin perder datos. La app reduce cada foto a 640 px antes de subirla, unos 30 a 60 KB.

### 2. Conectar la app

- **En la app publicada (Vercel o Netlify):** agrega dos variables de entorno, `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`, con esos valores, y vuelve a publicar.
- **En tu computadora:** copia `.env.example` como `.env.local`, pon los valores y corre `npm run dev`.

La *anon key* es pública por diseño: sin una cuenta de equipo registrada no deja ver ni cambiar nada. Las existencias solo se modifican mediante funciones del servidor que validan el perfil de cada persona.

### 3. Configurar cada equipo

Abre la app en el equipo y escribe el correo y la contraseña de ese equipo. Listo: desde ahí cada persona entra con su PIN. En la barra lateral se ve el estado: **Sincronizado**, **N por enviar** o **Sin conexión**.

### Agregar o cambiar personas

En el SQL Editor de Supabase:

```sql
select create_staff('María', 'cajero', '4821');                       -- nueva persona: 'admin', 'cajero' o 'almacen'
select set_staff_pin(id, '9090') from staff where name = 'María';     -- cambiar PIN
update staff set active = false where name = 'María';                 -- quitar acceso
```

Para cargar el catálogo real de productos, ver *Próximos pasos*.

## Cómo correrlo

Requiere [Node.js](https://nodejs.org) 20 o más reciente.

```bash
npm install
```

```bash
npm run dev
```

Abre la dirección que aparece (normalmente http://localhost:5173).

```bash
npm test
```

Pruebas de las reglas del negocio (precios, precio mayor, ITBIS, devuelta, existencias, anulación, entradas, ajustes, cuadre) y de la sincronización (cola de envío, reintentos sin conexión, rechazos del servidor, PIN). Las pruebas de la base de datos están en [`supabase/tests`](supabase/tests/README.md).

```bash
npm run build
```

Genera la versión para publicar en `dist/`.

## Publicarlo gratis

1. Crea una cuenta en [Vercel](https://vercel.com) o [Netlify](https://netlify.com) con tu GitHub.
2. Importa este repositorio. Vite se detecta solo: comando `npm run build`, carpeta `dist`.
3. Cada cambio que se suba a GitHub se publica automáticamente.

## Estructura

```
src/
  domain/      reglas del negocio puras (precios, ITBIS, permisos) + pruebas
  data/        estado, operaciones que mueven existencias, cola y sincronización con Supabase, datos de ejemplo
  ui/          componentes del sistema de diseño PLASTISOF
  screens/     pantallas (Login, Panel, Caja, Cierre, Ventas, Productos, Ficha, Entradas, Kardex, Receipt)
  styles/      tokens.css (generado del sistema de diseño), components.css, app.css
supabase/
  schema.sql   base de datos: tablas, funciones que mueven existencias, seguridad
  setup.sql    personas, equipos y NCF iniciales
  tests/       pruebas de la base de datos y del contrato app ↔ servidor
public/        logos oficiales
```

Toda modificación de existencias pasa por `src/data/store.ts` (`completeSale`, `voidSale`, `receiveGoods`, `adjustStock`, `saveProduct`) y deja su movimiento en el kardex. En modo en línea cada una agrega su operación a una cola (`outbox`) que `src/data/sync.ts` envía en orden a las funciones de `supabase/schema.sql`; cada operación lleva un id generado en el equipo, así un reenvío nunca se registra dos veces.

El diseño sale del sistema de diseño PLASTISOF: colores del logo (marino `#040D3D`, azul `#003CFE`), Space Grotesk, iconos Lucide, controles táctiles de 44 px como mínimo.

## Próximos pasos

1. **Catálogo real.** Importar los productos de PLASTISOF desde Excel, con fotos.
2. **Pantalla de usuarios** para que el administrador agregue personas y cambie PIN desde la app.
3. **Catálogo de precios** imprimible o para WhatsApp, versión Mayor y Detalle.
4. **Reportes** para el administrador.
5. **Instalable** en la tablet y el celular (PWA) y modo sin conexión al abrir la app sin internet.

## Preguntas abiertas del brief

- ¿Los precios se manejan **con o sin ITBIS incluido**? Hoy se cobran sin ITBIS y se suma el 18 % al total.
- ¿Se emitirán **NCF** reales desde el sistema? En línea el servidor los asigna de la secuencia que se cargue en `setup.sql`; hace falta la autorizada por la DGII.
- ¿El recibo lleva **razón social y RNC** (PLASTSOF SRL)?
- ¿Habrá **crédito** para clientes mayoristas (cuentas por cobrar)?
- ¿Una sola tienda o también **almacén separado**?
