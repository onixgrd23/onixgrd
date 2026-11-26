import { ArrowLeft, History, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useStore } from '../data/StoreProvider';
import { CATEGORIES } from '../data/seed';
import { adjustStock, saveProduct, uid } from '../data/store';
import { margin, money, stockStatus, units } from '../domain/rules';
import type { Product } from '../domain/types';
import { Button, EmptyState, Field, Modal, Select, StatusBadge } from '../ui';
import { Package } from 'lucide-react';
import { ProductPhoto } from './ProductPhoto';

const blank = (code = ''): Product => ({
  id: uid(), code, name: '', category: 'desechables', supplier: '', cost: 0, priceRetail: 0, priceWholesale: 0,
  wholesaleMinUnits: 100, minStock: 50, stock: 0, active: true,
  presentations: [{ id: uid(), label: 'Unidad', units: 1 }, { id: uid(), label: 'Paquete', units: 25 }, { id: uid(), label: 'Fardo', units: 500 }],
});

export default function Ficha() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { state, can, run, toast, user } = useStore();
  const nav = useNavigate();
  const existing = state.products.find((p) => p.id === id);
  const isNew = !id;
  const [p, setP] = useState<Product>(() => existing ?? blank(params.get('codigo') ?? ''));
  const [initial, setInitial] = useState('');
  const [adjusting, setAdjusting] = useState(false);

  if (!isNew && !existing) return <div className="app-page"><EmptyState icon={Package} title="Producto no encontrado" /></div>;

  const editable = can('editar_productos');
  const pricesEditable = can('editar_precios') || (isNew && editable);
  const set = <K extends keyof Product>(k: K, v: Product[K]) => setP((x) => ({ ...x, [k]: v }));
  const num = (v: string) => (v === '' ? 0 : parseFloat(v.replace(/[^\d.]/g, '')) || 0);
  const mRetail = margin(p.priceRetail, p.cost);
  const mWholesale = margin(p.priceWholesale, p.cost);
  const marginMsg = (m: number, price: number) => (price && price < p.cost ? { error: `Por debajo del costo (${money(p.cost)})` } : price ? { success: `Margen ${m} %` } : {});
  const live = existing ?? p;

  function save() {
    const ok = run((s) => saveProduct(s, { ...p, name: p.name.trim(), code: p.code.trim() }, user!.id, isNew ? Math.round(num(initial)) : 0));
    if (ok) { toast({ tone: 'success', title: 'Producto guardado', body: p.name }); nav('/productos'); }
  }

  return (
    <div className="app-page" style={{ maxWidth: 960 }}>
      <div className="app-page-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Button variant="ghost" icon={ArrowLeft} aria-label="Volver" onClick={() => nav('/productos')} />
          <h1 className="t-h1">{isNew ? 'Nuevo producto' : p.name}</h1>
        </div>
        {!isNew && (
          <div className="app-toolbar">
            <Link to={`/productos/${p.id}/kardex`} style={{ textDecoration: 'none' }}><Button variant="secondary" icon={History}>Movimientos</Button></Link>
            {can('ajustar_inventario') && <Button variant="secondary" icon={SlidersHorizontal} onClick={() => setAdjusting(true)}>Ajustar existencia</Button>}
          </div>
        )}
      </div>

      {!isNew && (
        <div className="app-panel" style={{ display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap' }}>
          <div><div className="t-muted">Existencia actual</div><div className="t-fig">{units(live.stock)} u.</div></div>
          <div><div className="t-muted">Mínimo</div><div className="t-h2 t-num">{units(live.minStock)} u.</div></div>
          <StatusBadge status={stockStatus(live)} />
          <div className="t-muted" style={{ flex: 1, minWidth: 200 }}>La existencia solo cambia con entradas, ventas, anulaciones y ajustes. Todo queda en Movimientos.</div>
        </div>
      )}

      <fieldset disabled={!editable} style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div className="app-panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <h2 className="t-h2">Datos del producto</h2>
          <div className="ficha-datos">
          <ProductPhoto productId={p.id} name={p.name} value={p.image} editable={editable} onChange={(url) => set('image', url)} />
          <div className="app-form">
            <Field label="Nombre" value={p.name} onChange={(e) => set('name', e.target.value)} autoFocus={isNew} placeholder="Ej.: Vaso foam 8 oz" />
            <Field label="Código de barras" value={p.code} onChange={(e) => set('code', e.target.value.replace(/\s/g, ''))} placeholder="Escanea o escribe" />
            <Select label="Categoría" value={p.category} onChange={(e) => set('category', e.target.value as Product['category'])}>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </Select>
            <Field label="Proveedor" value={p.supplier} onChange={(e) => set('supplier', e.target.value)} list="proveedores" />
            <datalist id="proveedores">{[...new Set(state.products.map((x) => x.supplier))].map((s) => <option key={s} value={s} />)}</datalist>
          </div>
          </div>
        </div>

        <div className="app-panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <h2 className="t-h2">Costo y precios <span className="t-muted">· por unidad, sin ITBIS</span></h2>
          {!pricesEditable && <p className="t-muted" style={{ margin: 0 }}>Solo el administrador puede cambiar precios.</p>}
          <div className="app-form">
            <Field label="Costo" prefix="RD$" inputMode="decimal" value={p.cost || ''} disabled={!pricesEditable} onChange={(e) => set('cost', num(e.target.value))} />
            <Field label="Precio detalle" prefix="RD$" inputMode="decimal" value={p.priceRetail || ''} disabled={!pricesEditable} onChange={(e) => set('priceRetail', num(e.target.value))} {...marginMsg(mRetail, p.priceRetail)} />
            <Field label="Precio mayor" prefix="RD$" inputMode="decimal" value={p.priceWholesale || ''} disabled={!pricesEditable} onChange={(e) => set('priceWholesale', num(e.target.value))} {...marginMsg(mWholesale, p.priceWholesale)} />
            <Field label="Precio mayor desde" suffix="unidades" inputMode="numeric" value={p.wholesaleMinUnits || ''} disabled={!pricesEditable} onChange={(e) => set('wholesaleMinUnits', Math.round(num(e.target.value)))} hint="En una sola línea del ticket" />
            <Field label="Existencia mínima" suffix="unidades" inputMode="numeric" value={p.minStock || ''} onChange={(e) => set('minStock', Math.round(num(e.target.value)))} hint="Alerta de reposición al llegar aquí" />
            {isNew && <Field label="Existencia inicial" suffix="unidades" inputMode="numeric" value={initial} onChange={(e) => setInitial(e.target.value.replace(/\D/g, ''))} hint="Queda como entrada en Movimientos" />}
          </div>
        </div>

        <div className="app-panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <h2 className="t-h2">Presentaciones</h2>
          <p className="t-muted" style={{ margin: 0 }}>Al vender una presentación, el inventario rebaja las unidades que trae (un fardo de 500 rebaja 500).</p>
          {p.presentations.map((pr, i) => (
            <div key={pr.id} style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <Field label="Nombre" value={pr.label} style={{}} onChange={(e) => set('presentations', p.presentations.map((x) => (x.id === pr.id ? { ...x, label: e.target.value } : x)))} />
              <Field label="Unidades que trae" inputMode="numeric" value={pr.units || ''} suffix="u."
                onChange={(e) => set('presentations', p.presentations.map((x) => (x.id === pr.id ? { ...x, units: Math.round(num(e.target.value)) } : x)))} />
              <div className="t-num" style={{ minWidth: 200, paddingBottom: 12 }}>
                <span className="t-muted">Detalle </span><b>{money(p.priceRetail * pr.units)}</b>
                <span className="t-muted"> · Mayor </span><b>{money(p.priceWholesale * pr.units)}</b>
              </div>
              {p.presentations.length > 1 && i > 0 && <Button variant="ghost" icon={Trash2} aria-label={`Quitar ${pr.label}`} onClick={() => set('presentations', p.presentations.filter((x) => x.id !== pr.id))} />}
            </div>
          ))}
          <div><Button variant="ghost" icon={Plus} onClick={() => set('presentations', [...p.presentations, { id: uid(), label: '', units: 1 }])}>Agregar presentación</Button></div>
        </div>
      </fieldset>

      {editable && (
        <div className="app-toolbar" style={{ justifyContent: 'flex-end' }}>
          <Button variant="secondary" size="lg" onClick={() => nav('/productos')}>Cancelar</Button>
          <Button size="lg" onClick={save}>Guardar producto</Button>
        </div>
      )}

      {adjusting && existing && <Ajuste productId={existing.id} stock={existing.stock} onClose={() => setAdjusting(false)} />}
    </div>
  );
}

function Ajuste({ productId, stock, onClose }: { productId: string; stock: number; onClose(): void }) {
  const { run, toast, user } = useStore();
  const [counted, setCounted] = useState('');
  const [reason, setReason] = useState('Conteo físico');
  const [note, setNote] = useState('');
  const c = parseInt(counted, 10);
  const diff = isNaN(c) ? undefined : c - stock;
  return (
    <Modal title="Ajustar existencia" onClose={onClose} width={480}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button disabled={diff === undefined || diff === 0} onClick={() => {
          if (run((s) => adjustStock(s, { productId, counted: c, reason: note ? `${reason}: ${note}` : reason, userId: user!.id }))) {
            toast({ tone: 'success', title: 'Existencia ajustada', body: `${diff! > 0 ? '+' : ''}${units(diff!)} u.` }); onClose();
          }
        }}>Guardar ajuste</Button></>}>
      <div className="pos-due"><span>Existencia en sistema</span><strong>{units(stock)} u.</strong></div>
      <Field label="Cantidad real contada" suffix="unidades" inputMode="numeric" autoFocus value={counted} onChange={(e) => setCounted(e.target.value.replace(/\D/g, ''))}
        {...(diff !== undefined && diff !== 0 ? (diff < 0 ? { error: `Se rebajarán ${units(-diff)} unidades` } : { success: `Se sumarán ${units(diff)} unidades` }) : {})} />
      <Select label="Motivo (obligatorio)" value={reason} onChange={(e) => setReason(e.target.value)}>
        {['Conteo físico', 'Daño', 'Pérdida', 'Vencimiento', 'Otro'].map((r) => <option key={r}>{r}</option>)}
      </Select>
      <Field label="Detalle" placeholder="Opcional" value={note} onChange={(e) => setNote(e.target.value)} />
    </Modal>
  );
}
