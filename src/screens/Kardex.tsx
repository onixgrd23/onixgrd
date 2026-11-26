import { ArrowLeft, History } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useStore } from '../data/StoreProvider';
import { units } from '../domain/rules';
import type { MovementType } from '../domain/types';
import { Button, EmptyState } from '../ui';

const TYPE: Record<MovementType, string> = { entrada: 'Entrada', venta: 'Venta', devolucion: 'Devolución', anulacion: 'Anulación', ajuste: 'Ajuste' };

/** Historial de movimientos (kardex). Con :id muestra un producto; sin él, los últimos movimientos de todo el inventario. */
export default function Kardex() {
  const { id } = useParams();
  const { state } = useStore();
  const nav = useNavigate();
  const product = id ? state.products.find((p) => p.id === id) : undefined;
  const rows = state.movements.filter((m) => !id || m.productId === id).slice(0, id ? undefined : 200);
  const user = (uid: string) => state.users.find((u) => u.id === uid)?.name ?? '';
  const pname = (pid: string) => state.products.find((p) => p.id === pid)?.name ?? '';

  return (
    <div className="app-page">
      <div className="app-page-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {product && <Button variant="ghost" icon={ArrowLeft} aria-label="Volver" onClick={() => nav(`/productos/${product.id}`)} />}
          <div>
            <h1 className="t-h1">{product ? 'Movimientos' : 'Movimientos de inventario'}</h1>
            {product && <div className="t-muted">{product.name} · {product.code} · existencia actual <b>{units(product.stock)} u.</b></div>}
          </div>
        </div>
      </div>
      {rows.length === 0 ? <div className="app-panel"><EmptyState icon={History} title="Sin movimientos" /></div> : (
        <div className="ps-table-wrap">
          <table className="ps-table">
            <thead>
              <tr>
                <th>Fecha</th>
                {!product && <th>Producto</th>}
                <th>Tipo</th>
                <th>Referencia</th>
                <th className="hide-sm">Usuario</th>
                <th className="is-num">Cantidad</th>
                <th className="is-num">Existencia</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <td className="is-muted">{new Date(m.at).toLocaleString('es-DO', { dateStyle: 'short', timeStyle: 'short' })}</td>
                  {!product && <td><a href="#" onClick={(e) => { e.preventDefault(); nav(`/productos/${m.productId}/kardex`); }}>{pname(m.productId)}</a></td>}
                  <td>{TYPE[m.type]}</td>
                  <td>{m.ref ?? ''}{m.reason ? <div className="is-muted">{m.reason}</div> : null}</td>
                  <td className="hide-sm">{user(m.userId)}</td>
                  <td className={`is-num ${m.qty >= 0 ? 'is-pos' : 'is-neg'}`}>{m.qty > 0 ? '+' : '−'}{units(Math.abs(m.qty))}</td>
                  <td className="is-num is-stock">{units(m.stockAfter)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
