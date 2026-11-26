// Conexión con Supabase (base de datos en línea). Se activa si existen las variables
// VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY (ver .env.example y README.md).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { CashSession, GoodsReceipt, Movement, Product, Sale, User } from '../domain/types';
import type { Op, OpKind } from './store';

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const remoteConfigured = Boolean(URL && KEY);

let client: SupabaseClient | undefined;
export function supa(): SupabaseClient {
  if (!client) client = createClient(URL!, KEY!, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'plastisof:auth' } });
  return client;
}

export interface Device { id: string; code: string; name: string }

/** Equipo con sesión iniciada y registrado en la tabla devices. */
export async function currentDevice(): Promise<Device | 'signed-out' | 'unregistered'> {
  const { data } = await supa().auth.getSession();
  if (!data.session) return 'signed-out';
  const { data: dev, error } = await supa().from('devices').select('id, code, name').eq('id', data.session.user.id).maybeSingle();
  if (error) throw new TransientError(error.message);
  return dev ? (dev as Device) : 'unregistered';
}

export async function deviceSignIn(email: string, password: string): Promise<string | undefined> {
  const { error } = await supa().auth.signInWithPassword({ email: email.trim(), password });
  if (!error) return undefined;
  return /invalid/i.test(error.message) ? 'Correo o contraseña incorrectos' : error.message;
}

export async function deviceSignOut() {
  await supa().auth.signOut();
}

/** Error que se resuelve reintentando (sin conexión, servidor no disponible). */
export class TransientError extends Error {}
/** El servidor rechazó la operación por una regla del negocio: no sirve reintentar. */
export class RejectedError extends Error {}

const FN: Record<OpKind, string> = {
  open_session: 'open_session', close_session: 'close_session', register_sale: 'register_sale', void_sale: 'void_sale',
  receive_goods: 'receive_goods', adjust_stock: 'adjust_stock', save_product: 'save_product',
};

/** Envía una operación. Devuelve lo que responda la función (register_sale: {id, ncf, number}). */
export async function pushOp(op: Op): Promise<unknown> {
  let res;
  try {
    res = await supa().rpc(FN[op.kind], { p: op.payload });
  } catch (e) {
    throw new TransientError(String(e));
  }
  if (!res.error) return res.data;
  // P0001: excepción del negocio; 42501: permiso; 23xxx: datos inválidos. El resto (red, 5xx) se reintenta.
  const code = res.error.code ?? '';
  if (code === 'P0001' || code === '42501' || code.startsWith('23') || code.startsWith('22')) throw new RejectedError(res.error.message);
  throw new TransientError(res.error.message || 'Sin conexión con el servidor');
}

// ---------- Descarga ----------
/* eslint-disable @typescript-eslint/no-explicit-any */
const n = (v: unknown) => Number(v ?? 0);
const daysAgo = (d: number) => new Date(Date.now() - d * 86400000).toISOString();

export interface Snapshot {
  users: User[];
  products: Product[];
  sales: Sale[];
  sessions: CashSession[];
  receipts: GoodsReceipt[];
  movements: Movement[];
  maxNumberForDevice: number;
}

async function q<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  let r;
  try { r = await p; } catch (e) { throw new TransientError(String(e)); }
  if (r.error) throw new TransientError(r.error.message);
  return r.data as T;
}

export async function pullSnapshot(deviceCode: string): Promise<Snapshot> {
  const c = supa();
  const [staff, products, sales, sessions, receipts, movements, maxNum] = await Promise.all([
    q<any[]>(c.from('staff').select('id, name, role, salt, pin_hash').eq('active', true).order('name')),
    q<any[]>(c.from('products').select('*, presentations(*)').order('name').limit(5000)),
    q<any[]>(c.from('sales').select('*, sale_lines(*), payments(*)').gte('at', daysAgo(31)).order('at', { ascending: false }).limit(2000)),
    q<any[]>(c.from('cash_sessions').select('*').or(`closed_at.is.null,opened_at.gte.${daysAgo(31)}`).order('opened_at', { ascending: false })),
    q<any[]>(c.from('goods_receipts').select('*, goods_receipt_lines(*)').gte('at', daysAgo(90)).order('at', { ascending: false }).limit(500)),
    q<any[]>(c.from('stock_movements').select('*').order('at', { ascending: false }).limit(2000)),
    q<any[]>(c.from('sales').select('number').eq('device_code', deviceCode).order('number', { ascending: false }).limit(1)),
  ]);
  return {
    users: staff.map((s) => ({ id: s.id, name: s.name, role: s.role, salt: s.salt, pinHash: s.pin_hash })),
    products: products.map(mapProduct),
    sales: sales.map(mapSale),
    sessions: sessions.map((s) => ({
      id: s.id, cashierId: s.cashier_id, deviceCode: s.device_code, openedAt: s.opened_at, openingAmount: n(s.opening_amount),
      closedAt: s.closed_at ?? undefined, countedCash: s.counted_cash == null ? undefined : n(s.counted_cash),
    })),
    receipts: receipts.map((r) => ({
      id: r.id, at: r.at, userId: r.user_id, supplier: r.supplier, invoice: r.invoice,
      lines: (r.goods_receipt_lines ?? []).map((l: any) => ({ productId: l.product_id, units: l.units, cost: n(l.cost) })),
    })),
    movements: movements.map((m) => ({
      id: m.id, productId: m.product_id, at: m.at, userId: m.user_id, type: m.type, qty: m.qty, stockAfter: m.stock_after,
      ref: m.ref ?? undefined, reason: m.reason ?? undefined,
    })),
    maxNumberForDevice: maxNum[0]?.number ?? 1000,
  };
}

export function mapProduct(p: any): Product {
  return {
    id: p.id, code: p.code ?? '', name: p.name, category: p.category, supplier: p.supplier ?? '', cost: n(p.cost),
    priceRetail: n(p.price_retail), priceWholesale: n(p.price_wholesale), wholesaleMinUnits: p.wholesale_min_units,
    minStock: p.min_stock, stock: p.stock, image: p.image_url ?? undefined, active: p.active,
    presentations: [...(p.presentations ?? [])].sort((a: any, b: any) => a.sort - b.sort).map((x: any) => ({ id: x.id, label: x.label, units: x.units })),
  };
}

export function mapSale(s: any): Sale {
  return {
    id: s.id, number: s.number, deviceCode: s.device_code, at: s.at, cashierId: s.cashier_id, sessionId: s.session_id,
    mode: s.mode, customer: s.customer ?? undefined, subtotal: n(s.subtotal), discount: n(s.discount), itbis: n(s.itbis),
    total: n(s.total), change: n(s.change), ncf: s.ncf ?? undefined, ncfType: s.ncf ? s.ncf.slice(0, 3) : undefined,
    receipt: s.receipt, status: s.status, voidReason: s.void_reason ?? undefined, voidedBy: s.voided_by ?? undefined,
    payments: (s.payments ?? []).map((p: any) => ({ method: p.method, amount: n(p.amount) })),
    lines: (s.sale_lines ?? []).map((l: any) => ({
      key: l.key, productId: l.product_id, presentationId: l.presentation_id ?? '', qty: l.qty, name: l.name,
      presentationLabel: l.presentation_label, unitsPer: l.units_per, totalUnits: l.total_units, unitPrice: n(l.unit_price),
      retailUnitPrice: n(l.retail_unit_price), wholesaleApplied: l.wholesale_applied, subtotal: n(l.subtotal), stock: 0, exceedsStock: false,
    })),
  };
}

/** Avisa cuando otro equipo cambia productos (existencias) o registra ventas. */
export function subscribeChanges(onChange: () => void): () => void {
  const ch = supa()
    .channel('plastisof-cambios')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'sales' }, onChange)
    .subscribe();
  return () => { void supa().removeChannel(ch); };
}

// ---------- Fotos de productos (Supabase Storage, bucket público "productos") ----------
export async function uploadProductImage(productId: string, image: Blob): Promise<string> {
  const ext = image.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${productId}/${Date.now()}.${ext}`;
  let res;
  try {
    res = await supa().storage.from('productos').upload(path, image, { contentType: image.type, cacheControl: '31536000', upsert: false });
  } catch (e) {
    throw new TransientError(String(e));
  }
  if (res.error) {
    if (/bucket not found/i.test(res.error.message)) throw new RejectedError('Falta crear el espacio de fotos en Supabase (corre de nuevo supabase/schema.sql).');
    if (/row-level security|unauthorized|403/i.test(res.error.message)) throw new RejectedError('Este equipo no tiene permiso para subir fotos.');
    throw new TransientError(res.error.message);
  }
  return supa().storage.from('productos').getPublicUrl(path).data.publicUrl;
}
