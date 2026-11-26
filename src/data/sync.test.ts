import { describe, expect, it } from 'vitest';
import { completeSale, openSession, receiveGoods, voidSale, type AppState, type Op } from './store';
import { emptyRemoteState, flushOutbox, mergeSnapshot } from './sync';
import { RejectedError, TransientError } from './remote';
import { DEMO_PRODUCTS, DEMO_USERS } from './seed';
import { hashPin, checkPin } from '../domain/pin';

function remoteState(): AppState {
  return { ...emptyRemoteState('C1'), users: DEMO_USERS, products: DEMO_PRODUCTS };
}

function harness(initial: AppState) {
  let s = initial;
  return { get: () => s, set: (fn: (x: AppState) => AppState) => { s = fn(s); } };
}

function sellOne(s: AppState, opts: { ncfType?: 'B02'; offline?: boolean } = {}) {
  const { state, session } = openSession(s, 'u-caja', 1000);
  const p = state.products[0];
  return completeSale(state, {
    lines: [{ key: 'k', productId: p.id, presentationId: p.presentations[0].id, qty: 3 }], mode: 'detalle', discount: 0,
    payments: [{ method: 'efectivo', amount: 100 }], receipt: 'ninguno', cashierId: 'u-caja', sessionId: session.id, ...opts,
  });
}

describe('cola de sincronización', () => {
  it('en modo local no encola nada', () => {
    const local = { ...remoteState(), mode: 'local' as const };
    expect(sellOne(local).state.outbox).toEqual([]);
  });

  it('en línea encola apertura y venta con el payload que espera el servidor', () => {
    const { state, sale } = sellOne(remoteState());
    expect(state.outbox!.map((o) => o.kind)).toEqual(['open_session', 'register_sale']);
    const p = state.outbox![1].payload as any;
    expect(p).toMatchObject({ id: sale.id, number: 1001, user_id: 'u-caja', ncf_type: null });
    expect(p.lines[0]).toMatchObject({ units_per: 1, qty: 3, subtotal: 2.55 });
    expect(sale.deviceCode).toBe('C1');
    expect(state.movements[0].ref).toBe('Venta C1-1001');
  });

  it('el NCF lo asigna el servidor y necesita conexión', () => {
    expect(() => sellOne(remoteState(), { ncfType: 'B02', offline: true })).toThrow(/necesita conexión/);
    const { state, sale } = sellOne(remoteState(), { ncfType: 'B02' });
    expect(sale.ncf).toBeUndefined();
    expect((state.outbox![1].payload as any).ncf_type).toBe('B02');
  });

  it('envía en orden, aplica el NCF devuelto y vacía la cola', async () => {
    const { state, sale } = sellOne(remoteState(), { ncfType: 'B02' });
    const h = harness(state);
    const sent: string[] = [];
    const r = await flushOutbox(h.get, h.set, async (op: Op) => {
      sent.push(op.kind);
      return op.kind === 'register_sale' ? { id: sale.id, ncf: 'B0200000007', number: 1001 } : null;
    });
    expect(r).toBe('done');
    expect(sent).toEqual(['open_session', 'register_sale']);
    expect(h.get().outbox).toEqual([]);
    expect(h.get().sales[0].ncf).toBe('B0200000007');
  });

  it('sin conexión se detiene sin perder operaciones y luego continúa', async () => {
    let s = sellOne(remoteState()).state;
    s = receiveGoods(s, { supplier: 'Dart', invoice: 'F1', userId: 'u-almacen', updateCost: false, lines: [{ productId: 'p1', units: 10, cost: 1 }] });
    const h = harness(s);
    let calls = 0;
    const r1 = await flushOutbox(h.get, h.set, async () => { if (++calls === 2) throw new TransientError('offline'); return null; });
    expect(r1).toBe('offline');
    expect(h.get().outbox!.map((o) => o.kind)).toEqual(['register_sale', 'receive_goods']);
    const r2 = await flushOutbox(h.get, h.set, async () => null);
    expect(r2).toBe('done');
    expect(h.get().outbox).toEqual([]);
  });

  it('un rechazo del servidor queda para revisión y no bloquea lo demás', async () => {
    const { state, sale } = sellOne(remoteState());
    const s = voidSale(state, sale.id, 'u-admin', 'Prueba');
    const h = harness(s);
    await flushOutbox(h.get, h.set, async (op) => { if (op.kind === 'register_sale') throw new RejectedError('Falta cobrar 5.00'); return null; });
    expect(h.get().outbox).toEqual([]);
    expect(h.get().rejected!.map((o) => [o.kind, o.error])).toEqual([['register_sale', 'Falta cobrar 5.00']]);
  });

  it('la descarga del servidor solo reemplaza datos con la cola vacía y respeta la numeración del equipo', () => {
    const { state } = sellOne(remoteState());
    const snap = { users: [], products: [], sales: [], sessions: [], receipts: [], movements: [], maxNumberForDevice: 1500 };
    expect(mergeSnapshot(state, snap)).toBe(state);
    const merged = mergeSnapshot({ ...state, outbox: [] }, snap);
    expect(merged.products).toEqual([]);
    expect(merged.nextSaleNumber).toBe(1501);
  });
});

describe('PIN', () => {
  it('coincide con el hash del servidor (sha256 de salt:pin)', async () => {
    // Valor calculado en Postgres: encode(digest('abc:1111', 'sha256'), 'hex')
    expect(await hashPin('abc', '1111')).toBe('ee17fc27860546c56dbcd761ed3bccd2738021c652fd6af180a0a00504d996f0');
    const user = { id: 'x', name: 'Ana', role: 'cajero' as const, salt: 'abc', pinHash: await hashPin('abc', '1111') };
    expect(await checkPin(user, '1111')).toBe(true);
    expect(await checkPin(user, '1112')).toBe(false);
  });
});
