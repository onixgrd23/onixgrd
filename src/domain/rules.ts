// Reglas de negocio puras (sin React, sin almacenamiento). Probadas en rules.test.ts.
import type {
  Movement, MovementType, Payment, PricedLine, Product, Role, SaleMode, TicketLine,
} from './types';

export const ITBIS_RATE = 0.18;

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function money(n: number): string {
  return 'RD$ ' + (n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function saleLabel(s: { number: number; deviceCode?: string }): string {
  return s.deviceCode ? `${s.deviceCode}-${s.number}` : `#${s.number}`;
}

export function units(n: number): string {
  return (n || 0).toLocaleString('en-US');
}

export type StockStatus = 'ok' | 'low' | 'out';

export function stockStatus(p: Pick<Product, 'stock' | 'minStock'>): StockStatus {
  if (p.stock <= 0) return 'out';
  if (p.stock <= p.minStock) return 'low';
  return 'ok';
}

/** Margen de ganancia sobre el precio de venta, en %. */
export function margin(price: number, cost: number): number {
  if (!price) return 0;
  return Math.round(((price - cost) / price) * 1000) / 10;
}

/** Calcula precio, precio mayor automático y avisos de una línea del ticket. */
export function priceLine(line: TicketLine, product: Product, mode: SaleMode, unitsInOtherLines = 0): PricedLine {
  const pres = product.presentations.find((p) => p.id === line.presentationId) ?? product.presentations[0];
  const unitsPer = pres.units;
  const totalUnits = line.qty * unitsPer;
  const wholesaleApplied = mode === 'mayor' || totalUnits >= product.wholesaleMinUnits;
  const retailUnitPrice = round2(product.priceRetail * unitsPer);
  const unitPrice = wholesaleApplied ? round2(product.priceWholesale * unitsPer) : retailUnitPrice;
  return {
    ...line,
    name: product.name,
    presentationLabel: pres.label,
    unitsPer,
    totalUnits,
    unitPrice,
    retailUnitPrice,
    wholesaleApplied,
    subtotal: round2(unitPrice * line.qty),
    stock: product.stock,
    exceedsStock: totalUnits + unitsInOtherLines > product.stock,
  };
}

export function priceTicket(lines: TicketLine[], products: Map<string, Product>, mode: SaleMode): PricedLine[] {
  const out: PricedLine[] = [];
  for (const l of lines) {
    const p = products.get(l.productId);
    if (!p) continue;
    const other = lines
      .filter((o) => o.productId === l.productId && o.key !== l.key)
      .reduce((s, o) => s + o.qty * (p.presentations.find((x) => x.id === o.presentationId)?.units ?? 1), 0);
    out.push(priceLine(l, p, mode, other));
  }
  return out;
}

export interface Totals { subtotal: number; discount: number; base: number; itbis: number; total: number; }

export function totals(lines: PricedLine[], discount: number): Totals {
  const subtotal = round2(lines.reduce((s, l) => s + l.subtotal, 0));
  const d = Math.min(Math.max(discount || 0, 0), subtotal);
  const base = round2(subtotal - d);
  const itbis = round2(base * ITBIS_RATE);
  return { subtotal, discount: d, base, itbis, total: round2(base + itbis) };
}

/** Devuelta: lo que se entregó en efectivo menos lo que falta por cubrir después de los demás pagos. */
export function changeDue(total: number, payments: Payment[]): { paid: number; remaining: number; change: number } {
  const paid = round2(payments.reduce((s, p) => s + (p.amount || 0), 0));
  const nonCash = payments.filter((p) => p.method !== 'efectivo').reduce((s, p) => s + (p.amount || 0), 0);
  const cash = paid - nonCash;
  const remaining = round2(Math.max(total - paid, 0));
  const cashNeeded = Math.max(total - nonCash, 0);
  const change = round2(Math.max(cash - cashNeeded, 0));
  return { paid, remaining, change };
}

/** Aplica un movimiento a la existencia y devuelve el producto actualizado + el registro para el kardex. */
export function applyMovement(
  product: Product,
  type: MovementType,
  qty: number,
  meta: { id: string; at: string; userId: string; ref?: string; reason?: string },
): { product: Product; movement: Movement } {
  const stockAfter = product.stock + qty;
  return {
    product: { ...product, stock: stockAfter },
    movement: { id: meta.id, productId: product.id, at: meta.at, userId: meta.userId, type, qty, stockAfter, ref: meta.ref, reason: meta.reason },
  };
}

// --- Permisos por perfil (brief: "cada uno ve solo lo que le toca") ---
export type Permission =
  | 'vender' | 'abrir_caja' | 'cerrar_caja' | 'ver_inventario' | 'editar_productos' | 'editar_precios'
  | 'recibir_mercancia' | 'ajustar_inventario' | 'anular_ventas' | 'forzar_agotado' | 'ver_reportes';

const PERMS: Record<Role, Permission[]> = {
  cajero: ['vender', 'abrir_caja', 'ver_inventario'],
  almacen: ['ver_inventario', 'editar_productos', 'recibir_mercancia', 'ajustar_inventario'],
  admin: ['vender', 'abrir_caja', 'cerrar_caja', 'ver_inventario', 'editar_productos', 'editar_precios', 'recibir_mercancia', 'ajustar_inventario', 'anular_ventas', 'forzar_agotado', 'ver_reportes'],
};

export function can(role: Role | undefined, perm: Permission): boolean {
  return !!role && PERMS[role].includes(perm);
}

export function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function matchesSearch(p: Product, q: string): boolean {
  const n = normalize(q.trim());
  if (!n) return true;
  return normalize(p.name).includes(n) || p.code.includes(n);
}
