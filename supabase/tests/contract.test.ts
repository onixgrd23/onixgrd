// Prueba de contrato app ↔ base de datos: genera las operaciones exactamente como la app y las
// ejecuta en un Postgres local con supabase/schema.sql cargado. Se activa con PG_CONTRACT=1 y
// PGHOST/PGPORT/PGDATABASE apuntando a esa base (ver supabase/tests/README.md).
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { adjustStock, closeSession, completeSale, openSession, receiveGoods, saveProduct, uid, voidSale, type AppState } from '../../src/data/store';
import { emptyRemoteState } from '../../src/data/sync';
import { mapProduct, mapSale } from '../../src/data/remote';
import { hashPin, checkPin } from '../../src/domain/pin';

const run = process.env.PG_CONTRACT ? describe : describe.skip;

function sql(q: string, asDevice = true): string {
  const pre = asDevice ? "set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-0000000000c1', false);" : '';
  const out = execFileSync('psql', ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-c', pre + q], { encoding: 'utf8' }).trim().split('\n');
  return (asDevice ? out.slice(1) : out).join('\n'); // la primera línea es el resultado de set_config
}
const lit = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;

run('contrato con la base de datos', () => {
  it('cada operación de la app se aplica en el servidor y vuelve igual', async () => {
    // Preparación (como el dueño en el SQL Editor)
    sql(`grant select on all tables in schema public to authenticated;
      insert into devices values ('aaaaaaaa-0000-0000-0000-0000000000c1', 'C9', 'Caja contrato') on conflict do nothing;
      insert into ncf_sequences values ('B02', 1, 100) on conflict (type) do update set last_number = ncf_sequences.next_number + 100;`, false);
    const admin = sql(`select create_staff('Admin C', 'admin', '4321')`, false);
    const caja = sql(`select create_staff('Caja C', 'cajero', '1357')`, false);
    const alm = sql(`select create_staff('Alm C', 'almacen', '2468')`, false);

    // El PIN guardado por el servidor se verifica en la app
    const st = JSON.parse(sql(`select row_to_json(s) from staff s where id = '${caja}'`));
    expect(await checkPin({ id: caja, name: 'x', role: 'cajero', salt: st.salt, pinHash: st.pin_hash }, '1357')).toBe(true);
    expect(st.pin_hash).toBe(await hashPin(st.salt, '1357'));

    let s: AppState = { ...emptyRemoteState('C9'), users: [
      { id: admin, name: 'Admin C', role: 'admin' }, { id: caja, name: 'Caja C', role: 'cajero' }, { id: alm, name: 'Alm C', role: 'almacen' }] };
    const send = () => { for (const op of s.outbox!) { const r = sql(`select ${op.kind}(${lit(op.payload)})::text`); if (op.kind === 'register_sale') lastResult = JSON.parse(r); } s = { ...s, outbox: [] }; };
    let lastResult: { ncf?: string; number: number } | undefined;

    // Producto nuevo con existencia inicial (almacén)
    const pid = uid();
    s = saveProduct(s, {
      id: pid, code: '7460000' + Date.now().toString().slice(-6), name: 'Plato contrato', category: 'desechables', supplier: 'Prov',
      cost: 1, priceRetail: 2, priceWholesale: 1.5, wholesaleMinUnits: 100, minStock: 10, stock: 0, active: true,
      presentations: [{ id: uid(), label: 'Unidad', units: 1 }, { id: uid(), label: 'Fardo', units: 100 }],
    }, alm, 500);
    send();

    // Caja: apertura + venta de 2 fardos con NCF + venta en efectivo
    const o = openSession(s, caja, 1000); s = o.state;
    const prod = s.products[0];
    const r1 = completeSale(s, {
      lines: [{ key: 'a', productId: pid, presentationId: prod.presentations[1].id, qty: 2 }], mode: 'detalle', discount: 10,
      payments: [{ method: 'tarjeta', amount: 100 }, { method: 'efectivo', amount: 400 }], ncfType: 'B02',
      receipt: 'impreso', cashierId: caja, sessionId: o.session.id,
    });
    s = r1.state; send();
    expect(lastResult!.ncf).toMatch(/^B02\d{8}$/);

    // Recepción, ajuste, anulación (admin) y cierre
    s = receiveGoods(s, { supplier: 'Prov', invoice: 'F-' + Date.now(), userId: alm, updateCost: true, lines: [{ productId: pid, units: 300, cost: 1.1 }] });
    s = adjustStock(s, { productId: pid, counted: s.products[0].stock - 5, reason: 'Daño', userId: alm });
    s = voidSale(s, r1.sale.id, admin, 'Prueba contrato');
    s = closeSession(s, o.session.id, 1000);
    send();

    // Lo que devuelve el servidor (forma de PostgREST) coincide con lo que la app tiene
    const prow = JSON.parse(sql(`select row_to_json(x) from (select p.*, (select json_agg(pr) from presentations pr where pr.product_id = p.id) as presentations from products p where id = '${pid}') x`));
    const remoteProduct = mapProduct(prow);
    expect(remoteProduct.stock).toBe(s.products[0].stock);
    expect(remoteProduct.stock).toBe(500 - 200 + 300 - 5 + 200);
    expect(remoteProduct.cost).toBe(1.1);
    expect(remoteProduct.presentations.map((p) => p.units)).toEqual([1, 100]);

    const srow = JSON.parse(sql(`select row_to_json(x) from (select sa.*, (select json_agg(l) from sale_lines l where l.sale_id = sa.id) as sale_lines,
      (select json_agg(p) from payments p where p.sale_id = sa.id) as payments from sales sa where id = '${r1.sale.id}') x`));
    const remoteSale = mapSale(srow);
    expect(remoteSale).toMatchObject({ id: r1.sale.id, deviceCode: 'C9', total: r1.sale.total, itbis: r1.sale.itbis, discount: 10, change: r1.sale.change, status: 'anulada' });
    expect(remoteSale.lines[0]).toMatchObject({ qty: 2, unitsPer: 100, totalUnits: 200, wholesaleApplied: true, subtotal: r1.sale.lines[0].subtotal });

    const kardex = JSON.parse(sql(`select json_agg(m order by at) from stock_movements m where product_id = '${pid}'`));
    expect(kardex.map((m: { type: string; qty: number }) => [m.type, m.qty])).toEqual([['entrada', 500], ['venta', -200], ['entrada', 300], ['ajuste', -5], ['anulacion', 200]]);

    const sess = JSON.parse(sql(`select row_to_json(c) from cash_sessions c where id = '${o.session.id}'`));
    expect(sess.closed_at).not.toBeNull();
    expect(Number(sess.counted_cash)).toBe(1000);
  });
});
