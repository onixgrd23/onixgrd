import { Banknote, CreditCard, MessageCircle, Pause, Printer, ArrowLeftRight, ScanBarcode, Search, Trash2, TriangleAlert, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useStore } from '../data/StoreProvider';
import { PREVIEW } from '../data/storage';
import { CATEGORIES } from '../data/seed';
import { completeSale, currentSession, holdTicket, openSession, takeHeld, uid } from '../data/store';
import { changeDue, matchesSearch, money, priceTicket, round2, saleLabel, stockStatus, totals, units } from '../domain/rules';
import type { CategoryId, PaymentMethod, PricedLine, Product, ReceiptChannel, Sale, SaleMode, TicketLine } from '../domain/types';
import { Button, CategoryTabs, EmptyState, Field, Modal, ModeToggle, ProductCard, QtyStepper, StatusBadge } from '../ui';
import { Receipt } from './Receipt';

export default function Caja() {
  const { state, user } = useStore();
  const session = currentSession(state, user!.id);
  return session ? <Venta sessionId={session.id} /> : <Apertura />;
}

function Apertura() {
  const { user, run, toast } = useStore();
  const [amount, setAmount] = useState('');
  const today = new Date().toLocaleDateString('es-DO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <div className="app-page" style={{ maxWidth: 520, margin: '0 auto', justifyContent: 'center', minHeight: '100%' }}>
      <div className="app-panel" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <h1 className="t-h1">Apertura de caja</h1>
        <div className="app-list">
          <li><span className="t-muted">Cajero</span><b>{user!.name}</b></li>
          <li><span className="t-muted">Fecha</span><b>{today.charAt(0).toUpperCase() + today.slice(1)}</b></li>
        </div>
        <Field label="Monto inicial en efectivo" prefix="RD$" inputMode="decimal" size="lg" autoFocus placeholder="0.00"
          value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
        <Button size="lg" block onClick={() => {
          if (run((s) => openSession(s, user!.id, parseFloat(amount) || 0).state)) toast({ tone: 'success', title: 'Caja abierta', body: `Monto inicial ${money(parseFloat(amount) || 0)}` });
        }}>Abrir caja</Button>
      </div>
    </div>
  );
}

function Venta({ sessionId }: { sessionId: string }) {
  const { state, user, run, toast, can, online, remote, syncNow } = useStore();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<'todos' | CategoryId>('todos');
  const [mode, setMode] = useState<SaleMode>('detalle');
  const [lines, setLines] = useState<TicketLine[]>([]);
  const [customer, setCustomer] = useState('');
  const [discount, setDiscount] = useState('');
  const [paying, setPaying] = useState(false);
  const [doneId, setDone] = useState<string>();
  const [waitingNcf, setWaitingNcf] = useState(false);
  const done = state.sales.find((x) => x.id === doneId);
  const searchRef = useRef<HTMLInputElement>(null);

  const products = useMemo(() => new Map(state.products.map((p) => [p.id, p])), [state.products]);
  const visible = state.products.filter((p) => p.active && (cat === 'todos' || p.category === cat) && matchesSearch(p, q));
  const priced = priceTicket(lines, products, mode);
  const t = totals(priced, parseFloat(discount) || 0);
  const canForce = can('forzar_agotado');
  const blocked = !canForce && priced.some((l) => l.exceedsStock);

  useEffect(() => { searchRef.current?.focus(); }, []);

  function add(p: Product, presentationId = p.presentations[0].id) {
    if (p.stock <= 0 && !canForce) { toast({ tone: 'danger', title: `${p.name} está agotado` }); return; }
    setLines((ls) => {
      const ex = ls.find((l) => l.productId === p.id && l.presentationId === presentationId);
      if (ex) return ls.map((l) => (l === ex ? { ...l, qty: l.qty + 1 } : l));
      return [...ls, { key: uid(), productId: p.id, presentationId, qty: 1 }];
    });
  }
  const update = (key: string, patch: Partial<TicketLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const remove = (key: string) => setLines((ls) => ls.filter((l) => l.key !== key));
  const reset = () => { setLines([]); setCustomer(''); setDiscount(''); setMode('detalle'); setQ(''); searchRef.current?.focus(); };

  // Lector de código de barras: escribe el código y pulsa Enter.
  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    const code = q.trim();
    const exact = state.products.find((p) => p.code === code);
    const target = exact ?? (visible.length === 1 ? visible[0] : undefined);
    if (target) { add(target); setQ(''); }
  }

  function hold() {
    if (!lines.length) return;
    run((s) => holdTicket(s, { mode, customer, lines, discount: parseFloat(discount) || 0 }));
    toast({ tone: 'info', title: 'Venta en espera', body: 'Puedes retomarla desde la parte de arriba.' });
    reset();
  }
  function resume(id: string) {
    let ticket;
    run((s) => { const r = takeHeld(s, id); ticket = r.ticket; return r.state; });
    if (!ticket) return;
    if (lines.length) run((s) => holdTicket(s, { mode, customer, lines, discount: parseFloat(discount) || 0 }));
    const tk = ticket as { mode: SaleMode; customer?: string; lines: TicketLine[]; discount: number };
    setLines(tk.lines); setMode(tk.mode); setCustomer(tk.customer ?? ''); setDiscount(tk.discount ? String(tk.discount) : '');
  }

  const counts = { todos: state.products.filter((p) => p.active).length } as Record<string, number>;
  CATEGORIES.forEach((c) => (counts[c.id] = state.products.filter((p) => p.active && p.category === c.id).length));

  return (
    <div className="pos">
      <section className="pos-left" aria-label="Productos">
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end' }}>
          <Field ref={searchRef} label="Buscar o escanear" icon={q ? Search : ScanBarcode} size="lg" placeholder="Nombre o código de barras"
            value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onSearchKey} className="pos-search" />
        </div>
        {state.held.length > 0 && (
          <div className="pos-held" aria-label="Ventas en espera">
            {state.held.map((h, i) => (
              <button key={h.id} type="button" onClick={() => resume(h.id)} title="Retomar venta">
                <StatusBadge status="pending">En espera {i + 1}{h.customer ? ` · ${h.customer}` : ''} · {h.lines.length} art.</StatusBadge>
              </button>
            ))}
          </div>
        )}
        <CategoryTabs categories={[{ id: 'todos' as const, label: 'Todos' }, ...CATEGORIES].map((c) => ({ ...c, count: counts[c.id] }))} value={cat} onChange={(v) => setCat(v as typeof cat)} />
        {visible.length === 0 ? (
          <EmptyState icon={Search} title={`No hay productos con “${q}”`}>
            {can('editar_productos') && <Button icon={Plus} onClick={() => nav('/productos/nuevo?codigo=' + encodeURIComponent(q.trim()))}>Crear producto</Button>}
          </EmptyState>
        ) : (
          <div className="pos-grid">
            {visible.map((p) => {
              const pres = p.presentations[0];
              const unit = mode === 'mayor' ? p.priceWholesale : p.priceRetail;
              const st = stockStatus(p);
              return (
                <ProductCard key={p.id} name={p.name} presentation={pres.label + (pres.units > 1 ? ` × ${pres.units}` : '')}
                  price={round2(unit * pres.units)} stock={p.stock} status={st} image={p.image}
                  disabled={st === 'out' && !canForce} onAdd={() => add(p)} />
              );
            })}
          </div>
        )}
      </section>

      <aside className="pos-ticket" aria-label="Ticket">
        <div className="pos-ticket-head">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <h2 className="t-h2">Ticket {saleLabel({ number: state.nextSaleNumber, deviceCode: state.deviceCode })}</h2>
            <ModeToggle value={mode} onChange={setMode} />
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Field placeholder="Cliente (opcional)" value={customer} onChange={(e) => setCustomer(e.target.value)} aria-label="Cliente" style={{}} className="pos-search" />
            {lines.length > 0 && <Button variant="ghost" icon={Trash2} aria-label="Vaciar ticket" title="Vaciar ticket" onClick={reset} />}
          </div>
        </div>
        <div className="pos-ticket-lines">
          {priced.length === 0
            ? <EmptyState icon={ScanBarcode} title="Ticket vacío">Escanea o toca un producto para agregarlo.</EmptyState>
            : priced.map((l) => <Line key={l.key} l={l} product={products.get(l.productId)!} onQty={(qty) => update(l.key, { qty })}
                onPres={(presentationId) => update(l.key, { presentationId })} onRemove={() => remove(l.key)} />)}
        </div>
        <div className="pos-ticket-foot">
          <div className="ps-sum">
            {blocked && <div className="ps-line-warn" role="alert" style={{ marginBottom: 8 }}><TriangleAlert size={16} strokeWidth={2.5} aria-hidden />Hay cantidades mayores a la existencia. Ajústalas para cobrar.</div>}
            <div className="ps-sum-row"><span>Subtotal · {priced.reduce((a, b) => a + b.qty, 0)} artículos</span><b>{money(t.subtotal)}</b></div>
            <div className="pos-disc">
              <span className="ps-sum-row" style={{ flex: 1 }}><span>Descuento</span></span>
              <Field aria-label="Descuento" prefix="RD$" inputMode="decimal" placeholder="0.00" value={discount}
                onChange={(e) => setDiscount(e.target.value.replace(/[^\d.]/g, ''))} />
            </div>
            <div className="ps-sum-row"><span>ITBIS 18 %</span><b>{money(t.itbis)}</b></div>
            <div className="ps-sum-total"><span>Total</span><strong>{money(t.total)}</strong></div>
            <div className="ps-sum-actions">
              <Button variant="secondary" size="cta" icon={Pause} aria-label="Poner venta en espera" title="Poner en espera" disabled={!lines.length}
                onClick={hold} style={{ width: 72, padding: 0, justifyContent: 'center' }} />
              <Button size="cta" disabled={!lines.length || blocked} title={blocked ? 'Hay productos con cantidad mayor a la existencia' : undefined} onClick={() => setPaying(true)}>
                <span>Cobrar</span><span className="t-num">{money(t.total)}</span>
              </Button>
            </div>
          </div>
        </div>
      </aside>

      {paying && (
        <Cobro total={t.total} ncfNeedsConnection={remote && !online} onClose={() => setPaying(false)} onConfirm={async (c) => {
          let sale: Sale | undefined;
          const ok = run((s) => {
            const r = completeSale(s, {
              lines, mode, discount: parseFloat(discount) || 0, customer, payments: c.payments, ncfType: c.ncfType,
              receipt: c.receipt, cashierId: user!.id, sessionId, offline: !online, allowOutOfStock: canForce,
            });
            sale = r.sale;
            return r.state;
          });
          if (!ok || !sale) return;
          const saleId = (sale as Sale).id;
          setPaying(false);
          setDone(saleId);
          reset();
          // En línea el NCF lo asigna el servidor: se espera la respuesta antes de imprimir o enviar.
          if (remote && c.ncfType) {
            setWaitingNcf(true);
            const synced = await syncNow();
            setWaitingNcf(false);
            if (!synced) toast({ tone: 'warning', title: 'NCF pendiente', body: 'La venta quedó guardada; el comprobante se asignará al reconectar.' });
          }
          if (c.receipt === 'whatsapp') openWhatsApp(sale, c.phone);
          if (c.receipt === 'impreso' && !PREVIEW) setTimeout(() => window.print(), 300);
          if (!online) toast({ tone: 'info', title: 'Venta guardada sin conexión', body: 'Se sincronizará al volver la conexión.' });
        }} />
      )}
      {done && (
        <Modal title="Venta completada" onClose={() => setDone(undefined)} width={440}
          footer={<>
            {!PREVIEW && <Button variant="secondary" icon={Printer} onClick={() => window.print()}>Imprimir</Button>}
            <Button variant="secondary" icon={MessageCircle} onClick={() => openWhatsApp(done)}>WhatsApp</Button>
            <Button onClick={() => { setDone(undefined); searchRef.current?.focus(); }}>Nueva venta</Button>
          </>}>
          <div className="pos-due" style={{ background: 'var(--success-bg)', color: 'var(--success)' }}>
            <span>Devuelta</span><strong>{money(done.change)}</strong>
          </div>
          {waitingNcf ? <p className="t-muted" style={{ textAlign: 'center' }}>Obteniendo comprobante fiscal…</p> : <Receipt sale={done} />}
        </Modal>
      )}
    </div>
  );
}

function Line({ l, product, onQty, onPres, onRemove }: { l: PricedLine; product: Product; onQty(q: number): void; onPres(id: string): void; onRemove(): void }) {
  return (
    <div className="ps-line">
      <div>
        <div className="ps-line-name">{l.name}</div>
        <div className="ps-line-meta">
          <span>{money(l.unitPrice)} c/{l.presentationLabel.toLowerCase()}</span>
          {l.unitsPer > 1 && <span>· Rebaja {units(l.totalUnits)} u.</span>}
          {l.wholesaleApplied && <StatusBadge status="wholesale" />}
        </div>
        {product.presentations.length > 1 && (
          <div className="pos-pres" style={{ marginTop: 6 }} aria-label="Presentación">
            {product.presentations.map((p) => (
              <button key={p.id} type="button" aria-pressed={p.id === l.presentationId} onClick={() => onPres(p.id)}>
                {p.label}{p.units > 1 ? ` × ${units(p.units)}` : ''}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="ps-line-sub">
        {l.wholesaleApplied && l.retailUnitPrice !== l.unitPrice && <span className="ps-line-strike">{money(l.retailUnitPrice * l.qty)}</span>}
        {money(l.subtotal)}
      </div>
      <div className="ps-line-ctrl">
        <QtyStepper value={l.qty} onChange={onQty} />
        <Button variant="ghost" icon={Trash2} aria-label="Quitar del ticket" onClick={onRemove} />
      </div>
      {l.exceedsStock && (
        <div className="ps-line-warn" role="alert"><TriangleAlert size={16} strokeWidth={2.5} aria-hidden />
          {l.stock <= 0 ? 'Producto agotado: solo el administrador puede venderlo' : `Solo quedan ${units(l.stock)} unidades`}
        </div>
      )}
    </div>
  );
}

type Method = PaymentMethod | 'mixto';

function Cobro({ total, onClose, onConfirm, ncfNeedsConnection }: {
  total: number; onClose(): void; ncfNeedsConnection?: boolean;
  onConfirm(c: { payments: { method: PaymentMethod; amount: number }[]; ncfType?: 'B01' | 'B02'; receipt: ReceiptChannel; phone?: string }): void | Promise<void>;
}) {
  const [method, setMethod] = useState<Method>('efectivo');
  const [cash, setCash] = useState('');
  const [mix, setMix] = useState({ efectivo: '', tarjeta: '', transferencia: '' });
  const [ncf, setNcf] = useState(false);
  const [ncfType, setNcfType] = useState<'B01' | 'B02'>('B02');
  const [receipt, setReceipt] = useState<ReceiptChannel>('impreso');
  const [phone, setPhone] = useState('');
  const n = (v: string) => parseFloat(v) || 0;

  const payments =
    method === 'efectivo' ? [{ method: 'efectivo' as const, amount: n(cash) }]
      : method === 'mixto' ? (Object.keys(mix) as PaymentMethod[]).map((m) => ({ method: m, amount: n(mix[m]) }))
        : [{ method, amount: total }];
  const due = changeDue(total, payments);
  const ok = due.remaining <= 0 && (method !== 'mixto' || payments.filter((p) => p.method !== 'efectivo').reduce((a, b) => a + b.amount, 0) <= total);
  const quick = [total, Math.ceil(total / 100) * 100, Math.ceil(total / 500) * 500, Math.ceil(total / 1000) * 1000, 2000]
    .filter((v, i, a) => v >= total && a.indexOf(v) === i).slice(0, 4);

  const METHODS: [Method, string, typeof Banknote][] = [['efectivo', 'Efectivo', Banknote], ['tarjeta', 'Tarjeta', CreditCard], ['transferencia', 'Transferencia', ArrowLeftRight], ['mixto', 'Mixto', Plus]];

  return (
    <Modal title="Cobro" onClose={onClose} width={560}
      footer={<>
        <Button variant="secondary" size="lg" onClick={onClose}>Volver</Button>
        <Button size="lg" disabled={!ok} onClick={() => onConfirm({ payments, ncfType: ncf && !ncfNeedsConnection ? ncfType : undefined, receipt, phone })}>Confirmar cobro</Button>
      </>}>
      <div className="pos-due"><span className="t-h3">Total a cobrar</span><strong>{money(total)}</strong></div>
      <div className="app-seg" role="group" aria-label="Forma de pago">
        {METHODS.map(([m, label, Icon]) => <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)}><Icon size={22} aria-hidden />{label}</button>)}
      </div>
      {method === 'efectivo' && (<>
        <Field label="Recibido en efectivo" prefix="RD$" inputMode="decimal" size="lg" autoFocus placeholder="0.00" value={cash}
          onChange={(e) => setCash(e.target.value.replace(/[^\d.]/g, ''))} />
        <div className="pos-quick">{quick.map((v) => <Button key={v} variant="secondary" onClick={() => setCash(String(v))}>{v === total ? 'Exacto' : money(v)}</Button>)}</div>
      </>)}
      {method === 'mixto' && (
        <div className="app-form">
          {(['efectivo', 'tarjeta', 'transferencia'] as const).map((m) => (
            <Field key={m} label={m[0].toUpperCase() + m.slice(1)} prefix="RD$" inputMode="decimal" placeholder="0.00" value={mix[m]}
              onChange={(e) => setMix({ ...mix, [m]: e.target.value.replace(/[^\d.]/g, '') })} />
          ))}
        </div>
      )}
      {(method === 'efectivo' || method === 'mixto') && (
        <div className="pos-due" style={due.remaining > 0 ? { background: 'var(--warning-bg)', color: 'var(--warning)' } : { background: 'var(--success-bg)', color: 'var(--success)' }}>
          <span className="t-h3">{due.remaining > 0 ? 'Falta' : 'Devuelta'}</span>
          <strong>{money(due.remaining > 0 ? due.remaining : due.change)}</strong>
        </div>
      )}
      <label className="app-check"><input type="checkbox" checked={ncf && !ncfNeedsConnection} disabled={ncfNeedsConnection} onChange={(e) => setNcf(e.target.checked)} />Comprobante fiscal (NCF)</label>
      {ncfNeedsConnection && <p className="t-muted" style={{ margin: '-8px 0 0' }}>El NCF necesita conexión: el número lo asigna el servidor.</p>}
      {ncf && !ncfNeedsConnection && (
        <div className="app-seg" role="group" aria-label="Tipo de comprobante">
          <button type="button" aria-pressed={ncfType === 'B02'} onClick={() => setNcfType('B02')}>Consumidor final<span className="t-muted">B02</span></button>
          <button type="button" aria-pressed={ncfType === 'B01'} onClick={() => setNcfType('B01')}>Crédito fiscal<span className="t-muted">B01</span></button>
        </div>
      )}
      <div>
        <div className="ps-field-label" style={{ marginBottom: 8 }}>Recibo</div>
        <div className="app-seg" role="group" aria-label="Recibo">
          <button type="button" aria-pressed={receipt === 'impreso'} onClick={() => setReceipt('impreso')}><Printer size={20} aria-hidden />Impreso</button>
          <button type="button" aria-pressed={receipt === 'whatsapp'} onClick={() => setReceipt('whatsapp')}><MessageCircle size={20} aria-hidden />WhatsApp</button>
          <button type="button" aria-pressed={receipt === 'ninguno'} onClick={() => setReceipt('ninguno')}>Ninguno</button>
        </div>
      </div>
      {receipt === 'whatsapp' && <Field label="WhatsApp del cliente" inputMode="tel" placeholder="809 555 0000" value={phone} onChange={(e) => setPhone(e.target.value)} />}
    </Modal>
  );
}

function openWhatsApp(sale: Sale, phone?: string) {
  const lines = sale.lines.map((l) => `${l.qty} × ${l.name} (${l.presentationLabel}) ${money(l.subtotal)}`).join('\n');
  const text = `PLASTISOF — Venta ${saleLabel(sale)}\n${lines}\nITBIS: ${money(sale.itbis)}\nTotal: ${money(sale.total)}\nGracias por su compra.`;
  const digits = (phone ?? '').replace(/\D/g, '');
  const num = digits.length === 10 ? '1' + digits : digits;
  window.open(`https://wa.me/${num}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}
