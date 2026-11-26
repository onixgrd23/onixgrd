// Sincronización: envía la cola de operaciones en orden y luego descarga el estado del servidor.
// Funciones puras + dependencias inyectadas para poder probarlas sin servidor (sync.test.ts).
import { RejectedError, type Snapshot } from './remote';
import type { AppState, Op } from './store';

export type FlushResult = 'done' | 'offline';

/**
 * Envía las operaciones pendientes, una por una y en orden.
 * - Éxito: se quita de la cola (y se aplica la respuesta, por ejemplo el NCF asignado).
 * - Rechazo del negocio: se quita y se guarda en `rejected` para revisión; se sigue con la próxima.
 * - Sin conexión u otro error: se detiene y se reintenta más tarde, sin perder nada.
 */
export async function flushOutbox(
  get: () => AppState,
  set: (fn: (s: AppState) => AppState) => void,
  push: (op: Op) => Promise<unknown>,
): Promise<FlushResult> {
  for (;;) {
    const op = get().outbox?.[0];
    if (!op) return 'done';
    try {
      const result = await push(op);
      set((s) => applyResult(removeOp(s, op.id), op, result));
    } catch (e) {
      if (e instanceof RejectedError) {
        set((s) => ({ ...removeOp(s, op.id), rejected: [...(s.rejected ?? []), { ...op, error: e.message }] }));
        continue;
      }
      return 'offline';
    }
  }
}

function removeOp(s: AppState, id: string): AppState {
  return { ...s, outbox: (s.outbox ?? []).filter((o) => o.id !== id) };
}

function applyResult(s: AppState, op: Op, result: unknown): AppState {
  if (op.kind !== 'register_sale' || !result || typeof result !== 'object') return s;
  const r = result as { id: string; ncf?: string | null; number?: number };
  return {
    ...s,
    sales: s.sales.map((x) => (x.id === r.id
      ? { ...x, ncf: r.ncf ?? x.ncf, number: r.number ?? x.number, pendingSync: undefined }
      : x)),
  };
}

/** Reemplaza los datos compartidos por los del servidor. Solo se llama con la cola vacía. */
export function mergeSnapshot(s: AppState, snap: Snapshot): AppState {
  if (s.outbox?.length) return s;
  return {
    ...s,
    users: snap.users,
    products: snap.products,
    sales: snap.sales,
    sessions: snap.sessions,
    receipts: snap.receipts,
    movements: snap.movements,
    nextSaleNumber: Math.max(s.nextSaleNumber, snap.maxNumberForDevice + 1),
    lastSyncAt: new Date().toISOString(),
  };
}

export function emptyRemoteState(deviceCode?: string): AppState {
  return {
    version: 1, users: [], products: [], movements: [], sales: [], sessions: [], receipts: [], held: [],
    nextSaleNumber: 1001, nextNcf: { B01: 1, B02: 1 }, mode: 'remote', deviceCode, outbox: [], rejected: [],
  };
}
