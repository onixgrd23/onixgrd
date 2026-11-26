import { Banknote, Package, Receipt, ShoppingCart, TriangleAlert, Truck } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useStore } from '../data/StoreProvider';
import { money, stockStatus, units } from '../domain/rules';
import { Button, MetricCard, Notice, StatusBadge } from '../ui';

export default function Panel() {
  const { state, can, user } = useStore();
  const nav = useNavigate();
  const today = new Date().toDateString();
  const todays = state.sales.filter((s) => s.status === 'completada' && new Date(s.at).toDateString() === today);
  const total = todays.reduce((a, b) => a + b.total, 0);
  const mayor = todays.filter((s) => s.mode === 'mayor' || s.lines.some((l) => l.wholesaleApplied)).length;
  const low = state.products.filter((p) => p.active && stockStatus(p) !== 'ok').sort((a, b) => a.stock - b.stock);
  const receipts = state.receipts.slice(0, 5);

  return (
    <div className="app-page">
      <div className="app-page-head">
        <div>
          <h1 className="t-h1">Hola, {user!.name.split(' ')[0]}</h1>
          <div className="t-muted">{cap(new Date().toLocaleDateString('es-DO', { weekday: 'long', day: 'numeric', month: 'long' }))}</div>
        </div>
        <div className="app-toolbar">
          {can('vender') && <Button size="lg" icon={ShoppingCart} onClick={() => nav('/caja')}>Ir a caja</Button>}
          <Button size="lg" variant="secondary" icon={Package} onClick={() => nav('/productos')}>Inventario</Button>
        </div>
      </div>

      {low.length > 0 && (
        <Notice tone="warning" title={`${low.length} productos en existencia baja o agotados`} action={<Button variant="ghost" onClick={() => nav('/productos?estado=bajo')}>Ver lista</Button>}>
          Revisa la reposición antes de la próxima entrada de mercancía.
        </Notice>
      )}

      <div className="app-grid app-grid-3">
        <MetricCard label="Ventas del día" icon={Banknote} value={money(total)} foot={`Hasta las ${new Date().toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit' })}`} />
        <MetricCard label="Número de ventas" icon={Receipt} value={todays.length} foot={`${todays.length - mayor} detalle · ${mayor} por mayor`} />
        <MetricCard label="Existencia baja" icon={TriangleAlert} value={low.length} tone={low.length ? 'warning' : undefined} foot="Productos por reponer" onClick={() => nav('/productos?estado=bajo')} />
      </div>

      <div className="app-grid app-grid-2">
        <div className="app-panel">
          <h2 className="t-h2">Por reponer</h2>
          {low.length === 0 ? <p className="t-muted">Todo en existencia.</p> : (
            <ul className="app-list">
              {low.slice(0, 8).map((p) => (
                <li key={p.id}>
                  <Link to={`/productos/${p.id}`}>{p.name}</Link>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span className="t-num"><b>{units(p.stock)}</b> <span className="t-muted">/ mín. {units(p.minStock)}</span></span>
                    <StatusBadge status={stockStatus(p)} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="app-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 className="t-h2">Últimas entradas de mercancía</h2>
            {can('recibir_mercancia') && <Button variant="ghost" icon={Truck} onClick={() => nav('/entradas')}>Recibir</Button>}
          </div>
          {receipts.length === 0 ? <p className="t-muted">Todavía no se ha registrado ninguna entrada.</p> : (
            <ul className="app-list">
              {receipts.map((r) => (
                <li key={r.id}>
                  <span><b>{r.supplier}</b><br /><span className="t-muted">Factura {r.invoice} · {new Date(r.at).toLocaleDateString('es-DO')}</span></span>
                  <span className="t-num">{units(r.lines.reduce((a, l) => a + l.units, 0))} u.</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
