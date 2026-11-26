import { useState } from 'react';
import { useStore } from '../data/StoreProvider';
import { closeSession, currentSession, summarizeSession } from '../data/store';
import { money, round2, saleLabel } from '../domain/rules';
import { Button, EmptyState, Field, MetricCard, Modal, StatusBadge } from '../ui';
import { ChartColumn } from 'lucide-react';

export default function Cierre() {
  const { state, user, run, toast } = useStore();
  const session = currentSession(state, user!.id);
  const [counted, setCounted] = useState('');
  const [confirming, setConfirming] = useState(false);

  if (!session) {
    return (
      <div className="app-page">
        <h1 className="t-h1">Cierre de caja</h1>
        <div className="app-panel"><EmptyState icon={ChartColumn} title="No tienes una caja abierta">Abre la caja desde la pantalla de Caja para empezar a vender.</EmptyState></div>
      </div>
    );
  }
  const sum = summarizeSession(state, session.id);
  const c = parseFloat(counted);
  const diff = isNaN(c) ? undefined : round2(c - sum.expectedCash);

  return (
    <div className="app-page">
      <div className="app-page-head">
        <div>
          <h1 className="t-h1">Cierre de caja</h1>
          <div className="t-muted">{user!.name} · abierta {new Date(session.openedAt).toLocaleString('es-DO')}</div>
        </div>
      </div>
      <div className="app-grid app-grid-3">
        <MetricCard label="Efectivo" value={money(sum.byMethod.efectivo)} foot="Neto, después de devueltas" />
        <MetricCard label="Tarjeta" value={money(sum.byMethod.tarjeta)} />
        <MetricCard label="Transferencia" value={money(sum.byMethod.transferencia)} />
        <MetricCard label="Total vendido" value={money(sum.totalSold)} foot={`${sum.sales.length} ventas`} />
      </div>
      <div className="app-grid app-grid-2">
        <div className="app-panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <h2 className="t-h2">Cuadre de efectivo</h2>
          <ul className="app-list">
            <li><span>Monto inicial</span><b className="t-num">{money(session.openingAmount)}</b></li>
            <li><span>Ventas en efectivo</span><b className="t-num">{money(sum.byMethod.efectivo)}</b></li>
            <li><span><b>Efectivo esperado</b></span><b className="t-fig">{money(sum.expectedCash)}</b></li>
          </ul>
          <Field label="Efectivo contado" prefix="RD$" inputMode="decimal" size="lg" placeholder="0.00" value={counted}
            onChange={(e) => setCounted(e.target.value.replace(/[^\d.]/g, ''))} />
          {diff !== undefined && (
            <div className="pos-due" style={diff === 0 ? { background: 'var(--success-bg)', color: 'var(--success)' } : { background: 'var(--danger-bg)', color: 'var(--danger)' }}>
              <span className="t-h3">{diff === 0 ? 'Cuadra' : diff > 0 ? 'Sobrante' : 'Faltante'}</span><strong>{money(Math.abs(diff))}</strong>
            </div>
          )}
          <Button size="lg" disabled={diff === undefined} onClick={() => setConfirming(true)}>Cerrar caja</Button>
          {confirming && (
            <Modal title="¿Cerrar la caja?" onClose={() => setConfirming(false)} width={440}
              footer={<>
                <Button variant="secondary" onClick={() => setConfirming(false)}>Volver</Button>
                <Button onClick={() => {
                  setConfirming(false);
                  if (run((s) => closeSession(s, session.id, c))) toast({ tone: 'success', title: 'Caja cerrada', body: diff === 0 ? 'El efectivo cuadra.' : `Diferencia: ${money(diff!)}` });
                }}>Sí, cerrar caja</Button>
              </>}>
              <p style={{ margin: 0 }}>Después no se pueden registrar más ventas en este turno. Efectivo contado: <b>{money(c)}</b>{diff ? <> · {diff > 0 ? 'sobrante' : 'faltante'} de <b>{money(Math.abs(diff))}</b></> : null}.</p>
            </Modal>
          )}
        </div>
        <div className="app-panel">
          <h2 className="t-h2" style={{ marginBottom: 8 }}>Ventas anuladas</h2>
          {sum.voided.length === 0 ? <p className="t-muted">Ninguna en este turno.</p> : (
            <ul className="app-list">
              {sum.voided.map((v) => (
                <li key={v.id}><span><b>{saleLabel(v)}</b> · {v.voidReason}</span><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span className="t-num">{money(v.total)}</span><StatusBadge status="out">Anulada</StatusBadge></span></li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
