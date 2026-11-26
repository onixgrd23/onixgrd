import { Plus, Search, Trash2, Truck } from 'lucide-react';
import { useState } from 'react';
import { useStore } from '../data/StoreProvider';
import { receiveGoods } from '../data/store';
import { matchesSearch, money, units } from '../domain/rules';
import { Button, EmptyState, Field } from '../ui';

interface Row { productId: string; presentationId: string; qty: number; cost: string }

export default function Entradas() {
  const { state, run, toast, user, can } = useStore();
  const [supplier, setSupplier] = useState('');
  const [invoice, setInvoice] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState('');
  const [updateCost, setUpdateCost] = useState(true);
  const products = new Map(state.products.map((p) => [p.id, p]));
  const suppliers = [...new Set(state.products.map((p) => p.supplier).filter(Boolean))];
  const results = q.trim() ? state.products.filter((p) => matchesSearch(p, q)).slice(0, 6) : [];

  const add = (productId: string) => {
    const p = products.get(productId)!;
    const big = p.presentations[p.presentations.length - 1];
    setRows((r) => [...r, { productId, presentationId: big.id, qty: 1, cost: String(p.cost) }]);
    setQ('');
    if (!supplier && p.supplier) setSupplier(p.supplier);
  };
  const unitsOf = (r: Row) => r.qty * (products.get(r.productId)!.presentations.find((x) => x.id === r.presentationId)?.units ?? 1);
  const total = rows.reduce((a, r) => a + unitsOf(r) * (parseFloat(r.cost) || 0), 0);

  function save() {
    const ok = run((s) => receiveGoods(s, {
      supplier, invoice, userId: user!.id, updateCost: updateCost && can('editar_productos'),
      lines: rows.map((r) => ({ productId: r.productId, units: unitsOf(r), cost: parseFloat(r.cost) || 0 })),
    }));
    if (ok) {
      toast({ tone: 'success', title: 'Mercancía recibida', body: `${units(rows.reduce((a, r) => a + unitsOf(r), 0))} unidades sumadas al inventario` });
      setRows([]); setInvoice('');
    }
  }

  return (
    <div className="app-page" style={{ maxWidth: 1040 }}>
      <h1 className="t-h1">Entrada de mercancía</h1>
      <div className="app-panel app-form">
        <Field label="Proveedor" list="prov" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Elige o escribe" />
        <datalist id="prov">{suppliers.map((s) => <option key={s} value={s} />)}</datalist>
        <Field label="Número de factura" value={invoice} onChange={(e) => setInvoice(e.target.value)} placeholder="Ej.: B0100000123" />
      </div>

      <div className="app-panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ position: 'relative' }}>
          <Field icon={Search} label="Agregar producto" placeholder="Nombre o código de barras" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && results.length) add(results[0].id); }} />
          {results.length > 0 && (
            <ul className="app-list app-panel" style={{ position: 'absolute', left: 0, right: 0, zIndex: 5, padding: '0 16px', marginTop: 4, boxShadow: 'var(--shadow-pop)' }}>
              {results.map((p) => (
                <li key={p.id} className="row-link" onClick={() => add(p.id)}>
                  <span><b>{p.name}</b> <span className="t-muted">{p.code}</span></span><span className="t-muted t-num">Hay {units(p.stock)} u.</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {rows.length === 0 ? <EmptyState icon={Truck} title="Agrega los productos de la factura">Escanea el código o búscalo por nombre.</EmptyState> : (
          <div className="ps-table-wrap">
            <table className="ps-table">
              <thead><tr><th>Producto</th><th>Presentación</th><th className="is-num">Cantidad</th><th className="is-num">Unidades</th><th className="is-num">Costo por unidad</th><th className="is-num">Existencia después</th><th /></tr></thead>
              <tbody>
                {rows.map((r, i) => {
                  const p = products.get(r.productId)!;
                  const set = (patch: Partial<Row>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                  return (
                    <tr key={i}>
                      <td><b>{p.name}</b><div className="is-muted">{p.code}</div></td>
                      <td><select className="ps-select" style={{ height: 40 }} value={r.presentationId} onChange={(e) => set({ presentationId: e.target.value })} aria-label="Presentación">
                        {p.presentations.map((x) => <option key={x.id} value={x.id}>{x.label}{x.units > 1 ? ` × ${x.units}` : ''}</option>)}
                      </select></td>
                      <td className="is-num"><input className="ps-select" style={{ width: 80, textAlign: 'right' }} inputMode="numeric" aria-label="Cantidad" value={r.qty}
                        onChange={(e) => set({ qty: parseInt(e.target.value.replace(/\D/g, ''), 10) || 0 })} /></td>
                      <td className="is-num">{units(unitsOf(r))}</td>
                      <td className="is-num"><input className="ps-select" style={{ width: 90, textAlign: 'right' }} inputMode="decimal" aria-label="Costo" value={r.cost}
                        onChange={(e) => set({ cost: e.target.value.replace(/[^\d.]/g, '') })} /></td>
                      <td className="is-num is-pos">{units(p.stock + unitsOf(r))}</td>
                      <td><Button variant="ghost" icon={Trash2} aria-label="Quitar" onClick={() => setRows(rows.filter((_, j) => j !== i))} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 0 && <div className="t-muted">Costo total de la factura: <b className="t-num" style={{ color: 'var(--ink)' }}>{money(total)}</b></div>}
        {can('editar_productos') && <label className="app-check"><input type="checkbox" checked={updateCost} onChange={(e) => setUpdateCost(e.target.checked)} />Actualizar el costo de los productos con esta factura</label>}
      </div>

      <div className="app-toolbar" style={{ justifyContent: 'flex-end' }}>
        <Button size="lg" icon={Plus} disabled={!rows.length} onClick={save}>Guardar entrada</Button>
      </div>
    </div>
  );
}
