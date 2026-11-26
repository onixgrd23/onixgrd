import { useState } from 'react';
import { Receipt as ReceiptIcon } from 'lucide-react';
import { useStore } from '../data/StoreProvider';
import { PREVIEW } from '../data/storage';
import { voidSale } from '../data/store';
import { money, saleLabel } from '../domain/rules';
import type { Sale } from '../domain/types';
import { Button, EmptyState, Field, Modal, PinPad, StatusBadge } from '../ui';
import { Receipt } from './Receipt';

export default function Ventas() {
  const { state } = useStore();
  const [view, setView] = useState<Sale>();
  const [voiding, setVoiding] = useState<Sale>();
  const name = (id: string) => state.users.find((u) => u.id === id)?.name ?? '';
  const pending = new Set((state.outbox ?? []).filter((o) => o.kind === 'register_sale').map((o) => (o.payload as { id: string }).id));

  return (
    <div className="app-page">
      <h1 className="t-h1">Ventas</h1>
      {state.sales.length === 0 ? <div className="app-panel"><EmptyState icon={ReceiptIcon} title="Todavía no hay ventas" /></div> : (
        <div className="ps-table-wrap">
          <table className="ps-table">
            <thead><tr><th>#</th><th>Fecha</th><th className="hide-sm">Cajero</th><th className="hide-sm">Modalidad</th><th className="is-num">Total</th><th>Estado</th><th /></tr></thead>
            <tbody>
              {state.sales.map((s) => (
                <tr key={s.id}>
                  <td><a href="#" onClick={(e) => { e.preventDefault(); setView(s); }}>{saleLabel(s)}</a></td>
                  <td className="is-muted">{new Date(s.at).toLocaleString('es-DO')}</td>
                  <td className="hide-sm">{name(s.cashierId)}</td>
                  <td className="hide-sm">{s.mode === 'mayor' ? 'Por mayor' : 'Detalle'}</td>
                  <td className="is-num">{money(s.total)}</td>
                  <td>{s.status === 'anulada' ? <StatusBadge status="out">Anulada</StatusBadge> : pending.has(s.id) ? <StatusBadge status="pending">Por enviar</StatusBadge> : <StatusBadge status="ok">Completada</StatusBadge>}</td>
                  <td>{s.status === 'completada' && <Button variant="danger" onClick={() => setVoiding(s)}>Anular</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {view && <Modal title={`Venta ${saleLabel(view)}`} onClose={() => setView(undefined)} width={420}
        footer={PREVIEW ? undefined : <Button variant="secondary" onClick={() => window.print()}>Imprimir</Button>}><Receipt sale={view} /></Modal>}
      {voiding && <Anular sale={voiding} onClose={() => setVoiding(undefined)} />}
    </div>
  );
}

/** Anulación: motivo obligatorio + PIN del administrador. La mercancía vuelve al inventario. */
export function Anular({ sale, onClose }: { sale: Sale; onClose(): void }) {
  const { verifyAdmin, run, toast } = useStore();
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<'motivo' | 'pin'>('motivo');
  const [error, setError] = useState<string>();
  const [tries, setTries] = useState(0);
  return (
    <Modal title={`Anular venta ${saleLabel(sale)}`} onClose={onClose} width={440}
      footer={step === 'motivo' ? <><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button variant="danger" disabled={!reason.trim()} onClick={() => setStep('pin')}>Continuar</Button></> : undefined}>
      {step === 'motivo' ? (<>
        <p style={{ margin: 0 }}>Se anulará la venta de <b>{money(sale.total)}</b> y sus {sale.lines.reduce((a, l) => a + l.totalUnits, 0)} unidades volverán al inventario.</p>
        <Field label="Motivo" autoFocus placeholder="Ej.: el cliente devolvió la mercancía" value={reason} onChange={(e) => setReason(e.target.value)} />
      </>) : (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <div className="t-h3">PIN del administrador</div>
          <PinPad resetKey={tries} error={error} onComplete={async (pin) => {
            const admin = await verifyAdmin(pin);
            if (!admin) { setError('PIN incorrecto'); setTries((t) => t + 1); return; }
            if (run((s) => voidSale(s, sale.id, admin.id, reason))) { toast({ tone: 'success', title: `Venta ${saleLabel(sale)} anulada`, body: 'La mercancía volvió al inventario.' }); onClose(); }
          }} />
        </div>
      )}
    </Modal>
  );
}
