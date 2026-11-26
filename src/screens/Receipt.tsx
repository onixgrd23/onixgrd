import { asset } from '../data/storage';
import { useStore } from '../data/StoreProvider';
import { money, saleLabel } from '../domain/rules';
import type { Sale } from '../domain/types';

// Recibo para impresora térmica de 80 mm (se imprime con window.print; ver @media print en app.css).
export function Receipt({ sale }: { sale: Sale }) {
  const { state } = useStore();
  const cashier = state.users.find((u) => u.id === sale.cashierId)?.name ?? '';
  const d = new Date(sale.at);
  const pay = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia' };
  return (
    <div className="receipt">
      <img src={asset("plastisof-logo.png")} alt="PLASTISOF" />
      <div className="c">Distribuidora de desechables<br />La Vega, República Dominicana</div>
      <hr />
      <div className="r"><span>Venta {saleLabel(sale)}</span><span>{d.toLocaleDateString('es-DO')} {d.toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit' })}</span></div>
      <div>Cajero: {cashier}</div>
      {sale.customer && <div>Cliente: {sale.customer}</div>}
      {sale.ncf && <div>NCF: {sale.ncf} · {sale.ncf.startsWith('B01') ? 'Crédito fiscal' : 'Consumidor final'}</div>}
      {!sale.ncf && sale.ncfType && <div>NCF: pendiente de asignar</div>}
      <div>Modalidad: {sale.mode === 'mayor' ? 'Por mayor' : 'Detalle'}</div>
      <hr />
      {sale.lines.map((l) => (
        <div key={l.key} style={{ marginBottom: 4 }}>
          <div>{l.name}</div>
          <div className="r"><span>{l.qty} × {l.presentationLabel}{l.unitsPer > 1 ? ` (${l.unitsPer})` : ''} @ {money(l.unitPrice)}{l.wholesaleApplied ? ' M' : ''}</span><span>{money(l.subtotal)}</span></div>
        </div>
      ))}
      <hr />
      <div className="r"><span>Subtotal</span><span>{money(sale.subtotal)}</span></div>
      {sale.discount > 0 && <div className="r"><span>Descuento</span><span>− {money(sale.discount)}</span></div>}
      <div className="r"><span>ITBIS 18 %</span><span>{money(sale.itbis)}</span></div>
      <div className="r big"><span>TOTAL</span><span>{money(sale.total)}</span></div>
      <hr />
      {sale.payments.map((p) => <div key={p.method} className="r"><span>{pay[p.method]}</span><span>{money(p.amount)}</span></div>)}
      {sale.change > 0 && <div className="r"><span>Devuelta</span><span>{money(sale.change)}</span></div>}
      {sale.status === 'anulada' && <div className="c big">*** ANULADA ***</div>}
      <hr />
      <div className="c">Gracias por su compra.<br />M = precio por mayor</div>
    </div>
  );
}
