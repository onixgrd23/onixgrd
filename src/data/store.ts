// Estado de la aplicación y operaciones. Toda modificación de existencias pasa por aquí
// (venta, anulación, entrada, ajuste) y deja su movimiento en el kardex.
import { applyMovement, changeDue, priceTicket, round2, saleLabel, totals } from '../domain/rules';
import type {
  CashSession, GoodsReceipt, HeldTicket, Movement, MovementType, Payment, Product,
  ReceiptChannel, Sale, SaleMode, TicketLine, User,
} from '../domain/types';

export interface AppState {
  version: 1;
  users: User[];
  products: Product[];
  movements: Movement[];
  sales: Sale[];
  sessions: CashSession[];
  receipts: GoodsReceipt[];
  held: HeldTicket[];
  nextSaleNumber: number;
  nextNcf: { B01: number; B02: number };
  /** 'local': datos solo en este equipo (prueba). 'remote': sincronizado con Supabase. */
  mode?: 'local' | 'remote';
  /** Código de este equipo en modo en línea (C1, ALM…). */
  deviceCode?: string;
  /** Operaciones por enviar al servidor, en orden. Solo en modo en línea. */
  outbox?: Op[];
  /** Operaciones que el servidor rechazó (para revisión del administrador). */
  rejected?: (Op & { error: string })[];
  lastSyncAt?: string;
}

export type OpKind = 'open_session' | 'close_session' | 'register_sale' | 'void_sale' | 'receive_goods' | 'adjust_stock' | 'save_product';

/** Una operación pendiente de enviar: el payload es exactamente lo que recibe la función del servidor. */
export interface Op {
  id: string;
  kind: OpKind;
  at: string;
  label: string;
  payload: Record<string, unknown>;
}

export class BusinessError extends Error {}

export const uid = () =>
  (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));

const now = () => new Date().toISOString();

/** En modo en línea agrega la operación a la cola de envío; en modo local no hace nada. */
function enqueue(s: AppState, kind: OpKind, label: string, payload: Record<string, unknown>): AppState {
  if (s.mode !== 'remote') return s;
  return { ...s, outbox: [...(s.outbox ?? []), { id: uid(), kind, at: now(), label, payload }] };
}

function productMap(s: AppState) {
  return new Map(s.products.map((p) => [p.id, p]));
}

/** Aplica varios movimientos de existencia de forma atómica sobre el estado. */
function moveStock(
  s: AppState,
  items: { productId: string; qty: number; type: MovementType; ref?: string; reason?: string; id?: string }[],
  userId: string,
  at = now(),
): AppState {
  const products = productMap(s);
  const movements: Movement[] = [];
  for (const it of items) {
    const p = products.get(it.productId);
    if (!p) throw new BusinessError('Producto no encontrado');
    const r = applyMovement(p, it.type, it.qty, { id: it.id ?? uid(), at, userId, ref: it.ref, reason: it.reason });
    products.set(p.id, r.product);
    movements.push(r.movement);
  }
  return {
    ...s,
    products: s.products.map((p) => products.get(p.id)!),
    movements: [...movements.reverse(), ...s.movements],
  };
}

// ---------- Caja ----------

export function openSession(s: AppState, cashierId: string, openingAmount: number): { state: AppState; session: CashSession } {
  if (openingAmount < 0) throw new BusinessError('El monto inicial no puede ser negativo');
  const session: CashSession = { id: uid(), cashierId, deviceCode: s.deviceCode, openedAt: now(), openingAmount: round2(openingAmount) };
  const state = enqueue({ ...s, sessions: [session, ...s.sessions] }, 'open_session', 'Apertura de caja',
    { id: session.id, user_id: cashierId, opened_at: session.openedAt, opening_amount: session.openingAmount });
  return { state, session };
}

export function currentSession(s: AppState, cashierId: string): CashSession | undefined {
  return s.sessions.find((x) => x.cashierId === cashierId && !x.closedAt && (!s.deviceCode || !x.deviceCode || x.deviceCode === s.deviceCode));
}

export interface SaleInput {
  lines: TicketLine[];
  mode: SaleMode;
  discount: number;
  customer?: string;
  payments: Payment[];
  ncfType?: 'B01' | 'B02';
  receipt: ReceiptChannel;
  cashierId: string;
  sessionId: string;
  offline?: boolean;
  /** Solo administrador: permite vender productos agotados. */
  allowOutOfStock?: boolean;
}

export function completeSale(s: AppState, input: SaleInput): { state: AppState; sale: Sale } {
  if (!input.lines.length) throw new BusinessError('El ticket está vacío');
  const priced = priceTicket(input.lines, productMap(s), input.mode);
  if (!input.allowOutOfStock) {
    const agotado = priced.find((l) => l.stock <= 0);
    if (agotado) throw new BusinessError(`${agotado.name} está agotado. Solo el administrador puede venderlo.`);
    const excede = priced.find((l) => l.exceedsStock);
    if (excede) throw new BusinessError(`Solo quedan ${excede.stock.toLocaleString('en-US')} unidades de ${excede.name}. Ajusta la cantidad o pide al administrador.`);
  }
  const t = totals(priced, input.discount);
  const pay = changeDue(t.total, input.payments);
  if (pay.remaining > 0) throw new BusinessError(`Falta cobrar ${pay.remaining.toFixed(2)}`);

  let ncf: string | undefined;
  let nextNcf = s.nextNcf;
  if (input.ncfType && s.mode === 'remote' && input.offline) {
    throw new BusinessError('El comprobante fiscal (NCF) necesita conexión. Cobra sin NCF o espera a que vuelva la conexión.');
  }
  if (input.ncfType && s.mode !== 'remote') {
    const n = s.nextNcf[input.ncfType];
    ncf = input.ncfType + String(n).padStart(8, '0');
    nextNcf = { ...s.nextNcf, [input.ncfType]: n + 1 };
  }

  const at = now();
  const sale: Sale = {
    id: uid(),
    number: s.nextSaleNumber,
    deviceCode: s.deviceCode,
    ncfType: input.ncfType,
    at,
    cashierId: input.cashierId,
    sessionId: input.sessionId,
    mode: input.mode,
    customer: input.customer?.trim() || undefined,
    lines: priced,
    subtotal: t.subtotal,
    discount: t.discount,
    itbis: t.itbis,
    total: t.total,
    payments: input.payments.filter((p) => p.amount > 0),
    change: pay.change,
    ncf,
    receipt: input.receipt,
    status: 'completada',
    pendingSync: input.offline || undefined,
  };

  // Regla central: cada línea resta su cantidad en unidades (un fardo de 50 resta 50).
  let state = moveStock(
    s,
    priced.map((l) => ({ productId: l.productId, qty: -l.totalUnits, type: 'venta' as const, ref: `Venta ${saleLabel(sale)}` })),
    input.cashierId,
    at,
  );
  state = { ...state, sales: [sale, ...state.sales], nextSaleNumber: s.nextSaleNumber + 1, nextNcf };
  state = enqueue(state, 'register_sale', `Venta ${saleLabel(sale)}`, {
    id: sale.id, number: sale.number, at, user_id: sale.cashierId, session_id: sale.sessionId, mode: sale.mode,
    customer: sale.customer ?? null, discount: sale.discount, receipt: sale.receipt, ncf_type: input.ncfType ?? null,
    lines: priced.map((l) => ({
      key: l.key, product_id: l.productId, presentation_id: l.presentationId, name: l.name, presentation_label: l.presentationLabel,
      units_per: l.unitsPer, qty: l.qty, unit_price: l.unitPrice, retail_unit_price: l.retailUnitPrice,
      wholesale_applied: l.wholesaleApplied, subtotal: l.subtotal,
    })),
    payments: sale.payments,
  });
  return { state, sale };
}

/** Anulación: requiere administrador y motivo; devuelve todo a las existencias. */
export function voidSale(s: AppState, saleId: string, adminId: string, reason: string): AppState {
  const admin = s.users.find((u) => u.id === adminId);
  if (admin?.role !== 'admin') throw new BusinessError('Solo el administrador puede anular ventas');
  if (!reason.trim()) throw new BusinessError('Escribe el motivo de la anulación');
  const sale = s.sales.find((x) => x.id === saleId);
  if (!sale) throw new BusinessError('Venta no encontrada');
  if (sale.status === 'anulada') throw new BusinessError('Esta venta ya fue anulada');
  const state = moveStock(
    s,
    sale.lines.map((l) => ({ productId: l.productId, qty: l.totalUnits, type: 'anulacion' as const, ref: `Venta ${saleLabel(sale)}`, reason })),
    adminId,
  );
  return enqueue({
    ...state,
    sales: state.sales.map((x) => (x.id === saleId ? { ...x, status: 'anulada', voidReason: reason.trim(), voidedBy: adminId } : x)),
  }, 'void_sale', `Anulación ${saleLabel(sale)}`, { sale_id: saleId, user_id: adminId, reason: reason.trim(), at: now() });
}

export function holdTicket(s: AppState, t: Omit<HeldTicket, 'id' | 'at'>): AppState {
  return { ...s, held: [{ ...t, id: uid(), at: now() }, ...s.held] };
}

export function takeHeld(s: AppState, id: string): { state: AppState; ticket?: HeldTicket } {
  const ticket = s.held.find((h) => h.id === id);
  return { state: { ...s, held: s.held.filter((h) => h.id !== id) }, ticket };
}

export interface SessionSummary {
  sales: Sale[];
  voided: Sale[];
  byMethod: Record<'efectivo' | 'tarjeta' | 'transferencia', number>;
  totalSold: number;
  expectedCash: number;
}

export function summarizeSession(s: AppState, sessionId: string): SessionSummary {
  const session = s.sessions.find((x) => x.id === sessionId);
  const inSession = s.sales.filter((x) => x.sessionId === sessionId);
  const sales = inSession.filter((x) => x.status === 'completada');
  const byMethod = { efectivo: 0, tarjeta: 0, transferencia: 0 };
  for (const sale of sales) {
    for (const p of sale.payments) byMethod[p.method] += p.amount;
    byMethod.efectivo -= sale.change;
  }
  (Object.keys(byMethod) as (keyof typeof byMethod)[]).forEach((k) => (byMethod[k] = round2(byMethod[k])));
  return {
    sales,
    voided: inSession.filter((x) => x.status === 'anulada'),
    byMethod,
    totalSold: round2(sales.reduce((a, b) => a + b.total, 0)),
    expectedCash: round2((session?.openingAmount ?? 0) + byMethod.efectivo),
  };
}

export function closeSession(s: AppState, sessionId: string, countedCash: number): AppState {
  const session = s.sessions.find((x) => x.id === sessionId);
  if (!session) throw new BusinessError('Caja no encontrada');
  const closedAt = now();
  return enqueue(
    { ...s, sessions: s.sessions.map((x) => (x.id === sessionId ? { ...x, closedAt, countedCash: round2(countedCash) } : x)) },
    'close_session', 'Cierre de caja', { id: sessionId, user_id: session.cashierId, closed_at: closedAt, counted_cash: round2(countedCash) },
  );
}

// ---------- Inventario ----------

export function receiveGoods(
  s: AppState,
  input: { supplier: string; invoice: string; userId: string; lines: { productId: string; units: number; cost: number }[]; updateCost: boolean },
): AppState {
  if (!input.supplier.trim()) throw new BusinessError('Elige el proveedor');
  if (!input.invoice.trim()) throw new BusinessError('Escribe el número de factura');
  const lines = input.lines.filter((l) => l.units > 0);
  if (!lines.length) throw new BusinessError('Agrega al menos un producto con cantidad');
  if (s.receipts.some((r) => r.supplier === input.supplier && r.invoice.trim() === input.invoice.trim()))
    throw new BusinessError(`La factura ${input.invoice} de ${input.supplier} ya fue registrada`);
  const ref = `Factura ${input.invoice.trim()}`;
  let state = moveStock(s, lines.map((l) => ({ productId: l.productId, qty: l.units, type: 'entrada' as const, ref, reason: input.supplier })), input.userId);
  if (input.updateCost) {
    const costs = new Map(lines.map((l) => [l.productId, l.cost]));
    state = { ...state, products: state.products.map((p) => (costs.has(p.id) && costs.get(p.id)! > 0 ? { ...p, cost: round2(costs.get(p.id)!) } : p)) };
  }
  const receipt: GoodsReceipt = { id: uid(), at: now(), userId: input.userId, supplier: input.supplier.trim(), invoice: input.invoice.trim(), lines };
  return enqueue({ ...state, receipts: [receipt, ...state.receipts] }, 'receive_goods', `Entrada factura ${receipt.invoice}`, {
    id: receipt.id, at: receipt.at, user_id: input.userId, supplier: receipt.supplier, invoice: receipt.invoice, update_cost: input.updateCost,
    lines: lines.map((l) => ({ product_id: l.productId, units: l.units, cost: l.cost })),
  });
}

export function adjustStock(s: AppState, input: { productId: string; counted: number; reason: string; userId: string }): AppState {
  if (!input.reason.trim()) throw new BusinessError('El motivo del ajuste es obligatorio');
  const p = s.products.find((x) => x.id === input.productId);
  if (!p) throw new BusinessError('Producto no encontrado');
  const diff = Math.round(input.counted) - p.stock;
  if (diff === 0) throw new BusinessError('La cantidad contada es igual a la existencia actual');
  const id = uid();
  const at = now();
  return enqueue(
    moveStock(s, [{ productId: p.id, qty: diff, type: 'ajuste', reason: input.reason.trim(), id }], input.userId, at),
    'adjust_stock', `Ajuste ${p.name}`, { id, at, user_id: input.userId, product_id: p.id, qty: diff, reason: input.reason.trim() },
  );
}

export function saveProduct(s: AppState, product: Product, userId: string, initialStock = 0): AppState {
  if (!product.name.trim()) throw new BusinessError('El nombre es obligatorio');
  if (!product.presentations.length || product.presentations.some((p) => p.units < 1))
    throw new BusinessError('Cada presentación debe traer al menos 1 unidad');
  if (s.products.some((p) => p.code && p.code === product.code && p.id !== product.id))
    throw new BusinessError(`Ya existe un producto con el código ${product.code}`);
  const exists = s.products.some((p) => p.id === product.id);
  const payload = {
    user_id: userId, initial_stock: exists ? 0 : initialStock,
    product: {
      id: product.id, code: product.code, name: product.name, category: product.category, supplier: product.supplier,
      cost: product.cost, price_retail: product.priceRetail, price_wholesale: product.priceWholesale,
      wholesale_min_units: product.wholesaleMinUnits, min_stock: product.minStock, image_url: product.image ?? null, active: product.active,
    },
    presentations: product.presentations.map((p) => ({ id: p.id, label: p.label, units: p.units })),
  };
  if (exists) {
    // La existencia no se edita desde la ficha: solo con entradas, ventas o ajustes.
    return enqueue({ ...s, products: s.products.map((p) => (p.id === product.id ? { ...product, stock: p.stock } : p)) },
      'save_product', `Producto ${product.name}`, payload);
  }
  let state: AppState = { ...s, products: [{ ...product, stock: 0 }, ...s.products] };
  if (initialStock > 0) state = moveStock(state, [{ productId: product.id, qty: initialStock, type: 'entrada', reason: 'Existencia inicial' }], userId);
  return enqueue(state, 'save_product', `Producto ${product.name}`, payload);
}
