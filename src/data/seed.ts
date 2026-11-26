// Datos de ejemplo para probar el sistema. Reemplazar por el catálogo real de PLASTISOF.
import type { Category, Product, User } from '../domain/types';
import type { AppState } from './store';

export const CATEGORIES: Category[] = [
  { id: 'desechables', label: 'Desechables' },
  { id: 'empaques', label: 'Empaques' },
  { id: 'ecologica', label: 'Línea ecológica' },
  { id: 'higiene', label: 'Higiene' },
];

export const DEMO_USERS: User[] = [
  { id: 'u-admin', name: 'Administrador', role: 'admin', pin: '0000' },
  { id: 'u-caja', name: 'Ana (Caja)', role: 'cajero', pin: '1111' },
  { id: 'u-almacen', name: 'Luis (Almacén)', role: 'almacen', pin: '2222' },
];

type P = [code: string, name: string, cat: Product['category'], supplier: string, cost: number, retail: number, wholesale: number, wmin: number, min: number, stock: number, pres: [string, number][]];

const RAW: P[] = [
  ['7460123400128', 'Vaso foam 8 oz', 'desechables', 'Dart Caribe', 0.55, 0.85, 0.7, 500, 1000, 12400, [['Unidad', 1], ['Paquete', 25], ['Fardo', 1000]]],
  ['7460123400135', 'Vaso foam 12 oz', 'desechables', 'Dart Caribe', 0.78, 1.15, 0.95, 500, 1000, 640, [['Unidad', 1], ['Paquete', 25], ['Fardo', 1000]]],
  ['7460123400210', 'Plato llano foam 9"', 'desechables', 'Dart Caribe', 1.6, 2.4, 2.0, 250, 500, 5200, [['Unidad', 1], ['Paquete', 25], ['Fardo', 500]]],
  ['7460123400227', 'Cucharas plásticas blancas', 'desechables', 'Plásticos del Cibao', 0.32, 0.5, 0.4, 1000, 2000, 18000, [['Unidad', 1], ['Paquete', 50], ['Fardo', 1000]]],
  ['7460123400234', 'Tenedores plásticos blancos', 'desechables', 'Plásticos del Cibao', 0.32, 0.5, 0.4, 1000, 2000, 1500, [['Unidad', 1], ['Paquete', 50], ['Fardo', 1000]]],
  ['7460123400241', 'Bandeja foam #2', 'desechables', 'Dart Caribe', 1.1, 1.75, 1.45, 250, 500, 0, [['Unidad', 1], ['Paquete', 25], ['Fardo', 500]]],
  ['7460123400951', 'Caja de pizza 12" kraft', 'empaques', 'Cartonera Nacional', 12.5, 17.5, 14.75, 100, 200, 180, [['Unidad', 1], ['Paquete', 25], ['Fardo', 100]]],
  ['7460123400968', 'Caja de pizza 16" kraft', 'empaques', 'Cartonera Nacional', 18, 25, 21.5, 100, 150, 900, [['Unidad', 1], ['Paquete', 25], ['Fardo', 100]]],
  ['7460123401033', 'Envase bisagra 9×9 foam', 'empaques', 'Dart Caribe', 5.6, 8.25, 7.0, 200, 400, 3800, [['Unidad', 1], ['Paquete', 50], ['Fardo', 200]]],
  ['7460123401040', 'Envase redondo 16 oz con tapa', 'empaques', 'Plásticos del Cibao', 6.2, 9.5, 8.0, 250, 500, 2750, [['Unidad', 1], ['Paquete', 25], ['Fardo', 250]]],
  ['7460123401057', 'Bolsa delivery kraft mediana', 'empaques', 'Cartonera Nacional', 3.1, 4.75, 4.0, 500, 1000, 7000, [['Unidad', 1], ['Paquete', 50], ['Fardo', 500]]],
  ['7460123402210', 'Plato de bagazo 9"', 'ecologica', 'EcoPack RD', 4.3, 6.5, 5.5, 250, 500, 4600, [['Unidad', 1], ['Paquete', 50], ['Fardo', 500]]],
  ['7460123402227', 'Vaso de papel kraft 12 oz', 'ecologica', 'EcoPack RD', 3.4, 5.25, 4.4, 500, 1000, 820, [['Unidad', 1], ['Paquete', 50], ['Fardo', 1000]]],
  ['7460123402234', 'Sorbetes de papel', 'ecologica', 'EcoPack RD', 0.6, 1.0, 0.8, 1000, 1000, 15000, [['Unidad', 1], ['Paquete', 100], ['Fardo', 2500]]],
  ['7460123403200', 'Servilletas blancas 500 u.', 'higiene', 'Papelera Dominicana', 68, 95, 82, 12, 24, 310, [['Paquete', 1], ['Fardo', 12]]],
  ['7460123403217', 'Guantes de nitrilo talla M (caja 100)', 'higiene', 'Distribuidora Salud', 310, 425, 375, 10, 20, 14, [['Caja', 1], ['Fardo', 10]]],
  ['7460123403224', 'Papel toalla en rollo', 'higiene', 'Papelera Dominicana', 92, 135, 118, 12, 24, 260, [['Rollo', 1], ['Fardo', 12]]],
  ['7460123403231', 'Desinfectante multiuso galón', 'higiene', 'Distribuidora Salud', 145, 210, 185, 4, 10, 48, [['Galón', 1], ['Caja', 4]]],
];

export const DEMO_PRODUCTS: Product[] = RAW.map(([code, name, category, supplier, cost, priceRetail, priceWholesale, wholesaleMinUnits, minStock, stock, pres], i) => ({
  id: 'p' + (i + 1),
  code, name, category, supplier, cost, priceRetail, priceWholesale, wholesaleMinUnits, minStock, stock,
  presentations: pres.map(([label, u], j) => ({ id: `p${i + 1}-${j}`, label, units: u })),
  active: true,
}));

export function seedState(): AppState {
  return {
    version: 1,
    users: DEMO_USERS,
    products: DEMO_PRODUCTS,
    movements: DEMO_PRODUCTS.filter((p) => p.stock > 0).map((p) => ({
      id: 'm0-' + p.id, productId: p.id, at: '2026-11-20T12:00:00.000Z', userId: 'u-almacen',
      type: 'entrada' as const, qty: p.stock, stockAfter: p.stock, reason: 'Existencia inicial',
    })),
    sales: [],
    sessions: [],
    receipts: [],
    held: [],
    nextSaleNumber: 1001,
    nextNcf: { B01: 1, B02: 1 },
  };
}
