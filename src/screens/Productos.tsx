import { Download, Package, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useStore } from '../data/StoreProvider';
import { CATEGORIES } from '../data/seed';
import { matchesSearch, money, stockStatus, units, type StockStatus } from '../domain/rules';
import type { CategoryId } from '../domain/types';
import { Button, CategoryTabs, EmptyState, Field, StatusBadge } from '../ui';

const ESTADOS: { id: 'todos' | 'bajo' | 'agotado'; label: string }[] = [
  { id: 'todos', label: 'Todos los estados' }, { id: 'bajo', label: 'Bajo y agotado' }, { id: 'agotado', label: 'Solo agotados' },
];

export default function Productos() {
  const { state, can } = useStore();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<'todos' | CategoryId>('todos');
  const estado = (params.get('estado') ?? 'todos') as 'todos' | 'bajo' | 'agotado';

  const okEstado = (s: StockStatus) => estado === 'todos' || (estado === 'bajo' ? s !== 'ok' : s === 'out');
  const rows = state.products.filter((p) => p.active && (cat === 'todos' || p.category === cat) && matchesSearch(p, q) && okEstado(stockStatus(p)));
  const catLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

  function exportCsv() {
    const head = ['Código', 'Producto', 'Categoría', 'Existencia', 'Mínimo', 'Costo', 'Precio detalle', 'Precio mayor', 'Estado'];
    const est = { ok: 'En existencia', low: 'Bajo', out: 'Agotado' };
    const body = rows.map((p) => [p.code, p.name, catLabel(p.category), p.stock, p.minStock, p.cost, p.priceRetail, p.priceWholesale, est[stockStatus(p)]]);
    const csv = [head, ...body].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `productos-plastisof-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  return (
    <div className="app-page">
      <div className="app-page-head">
        <h1 className="t-h1">Productos</h1>
        <div className="app-toolbar">
          <Button variant="secondary" icon={Download} onClick={exportCsv} className="hide-sm">Exportar</Button>
          {can('editar_productos') && <Button icon={Plus} onClick={() => nav('/productos/nuevo')}>Nuevo producto</Button>}
        </div>
      </div>
      <div className="app-toolbar">
        <Field icon={Search} placeholder="Buscar por nombre o código" aria-label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} size="lg" />
        <div className="ps-mode" role="radiogroup" aria-label="Estado">
          {ESTADOS.map((e) => (
            <button key={e.id} type="button" role="radio" aria-checked={estado === e.id}
              onClick={() => setParams(e.id === 'todos' ? {} : { estado: e.id })}>{e.label}</button>
          ))}
        </div>
      </div>
      <CategoryTabs categories={[{ id: 'todos' as const, label: 'Todos' }, ...CATEGORIES]} value={cat} onChange={(v) => setCat(v as typeof cat)} />

      {rows.length === 0 ? (
        <div className="app-panel">
          <EmptyState icon={q ? Search : Package} title={q ? `No hay productos con “${q}”` : 'No hay productos en esta vista'}>
            {can('editar_productos') && q && <Button icon={Plus} onClick={() => nav('/productos/nuevo?codigo=' + encodeURIComponent(q))}>Crear producto</Button>}
          </EmptyState>
        </div>
      ) : (
        <div className="ps-table-wrap">
          <table className="ps-table">
            <thead>
              <tr>
                <th className="hide-sm" style={{ width: 56 }} />
                <th>Producto</th>
                <th className="hide-sm">Categoría</th>
                <th className="is-num">Existencia</th>
                <th className="is-num hide-sm">Precio detalle</th>
                <th className="is-num hide-sm">Precio mayor</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="row-link" onClick={() => nav(`/productos/${p.id}`)}>
                  <td className="hide-sm"><div className="ps-thumb">{p.image ? <img src={p.image} alt="" /> : <Package size={20} aria-hidden />}</div></td>
                  <td><div style={{ fontWeight: 700 }}>{p.name}</div><div className="is-muted">{p.code}</div></td>
                  <td className="is-muted hide-sm">{catLabel(p.category)}</td>
                  <td className="is-num is-stock">{units(p.stock)}</td>
                  <td className="is-num hide-sm">{money(p.priceRetail)}</td>
                  <td className="is-num hide-sm">{money(p.priceWholesale)}</td>
                  <td><StatusBadge status={stockStatus(p)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="t-muted" style={{ margin: 0 }}>Precios por unidad, sin ITBIS. {rows.length} productos.</p>
    </div>
  );
}
