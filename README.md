# PLASTISOF · Sistema de Inventario y Caja

Punto de venta e inventario conectados para PLASTISOF, distribuidora de desechables, empaques y artículos complementarios en La Vega, República Dominicana.

**Regla central:** cada producto que se vende en caja se descuenta solo del inventario. Caja e inventario leen y escriben la misma existencia: lo que entra suma, lo que se vende resta, y todo movimiento queda en el historial del producto (kardex).

## Qué hace hoy (versión 0.1)

| Módulo | Pantallas |
| --- | --- |
| Inicio | Inicio de sesión con usuario y PIN de 4 dígitos · Panel: ventas del día, número de ventas, existencia baja, últimas entradas |
| Caja | Apertura de caja · Venta: buscador y lector de código de barras, filtros por categoría, tarjetas con existencia, ticket con presentaciones (unidad, paquete, fardo), Detalle / Por mayor, precio mayor automático, descuento, ITBIS 18 %, ventas en espera · Cobro: efectivo con devuelta, tarjeta, transferencia o mixto, NCF B01/B02, recibo impreso (80 mm), por WhatsApp o ninguno · Cierre de caja (cuadre) · Ventas y anulación con PIN del administrador |
| Inventario | Lista de productos con filtros, estados y exportar a CSV · Ficha de producto con margen calculado y presentaciones · Ajuste de existencia con motivo obligatorio · Entrada de mercancía por factura · Historial de movimientos (kardex) |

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

> En esta versión los datos se guardan **en el navegador de cada equipo** (funciona sin internet). Para compartir las existencias entre la caja, el almacén y el celular hace falta el paso 2: la base de datos en línea (ver abajo).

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

Pruebas de las reglas del negocio: precios, precio mayor, ITBIS, devuelta, descuento de existencias, anulación, entradas, ajustes y cuadre.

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
  data/        estado, operaciones que mueven existencias, datos de ejemplo
  ui/          componentes del sistema de diseño PLASTISOF
  screens/     pantallas (Login, Panel, Caja, Cierre, Ventas, Productos, Ficha, Entradas, Kardex, Receipt)
  styles/      tokens.css (generado del sistema de diseño), components.css, app.css
supabase/
  schema.sql   base de datos para el paso 2
public/        logos oficiales
```

Toda modificación de existencias pasa por `src/data/store.ts` (`completeSale`, `voidSale`, `receiveGoods`, `adjustStock`, `saveProduct`) y deja su movimiento en el kardex.

El diseño sale del sistema de diseño PLASTISOF: colores del logo (marino `#040D3D`, azul `#003CFE`), Space Grotesk, iconos Lucide, controles táctiles de 44 px como mínimo.

## Próximos pasos

1. **Base de datos en línea (Supabase).** Crear el proyecto, correr `supabase/schema.sql` y conectar la app para que todos los equipos vean las mismas existencias en tiempo real. Las ventas hechas sin conexión se guardan en el equipo y se suben al volver (el esquema ya evita duplicarlas).
2. **Catálogo real.** Cargar los productos de PLASTISOF (se puede importar desde Excel) con fotos.
3. **Usuarios reales** y PIN guardados con cifrado en el servidor.
4. **Catálogo de precios** imprimible o para WhatsApp, versión Mayor y Detalle.
5. **Reportes** para el administrador.

## Preguntas abiertas del brief

- ¿Los precios se manejan **con o sin ITBIS incluido**? Hoy se cobran sin ITBIS y se suma el 18 % al total.
- ¿Se emitirán **NCF** reales desde el sistema? Hace falta la secuencia autorizada por la DGII; hoy se numeran desde B0100000001 / B0200000001.
- ¿El recibo lleva **razón social y RNC** (PLASTSOF SRL)?
- ¿Habrá **crédito** para clientes mayoristas (cuentas por cobrar)?
- ¿Una sola tienda o también **almacén separado**?
