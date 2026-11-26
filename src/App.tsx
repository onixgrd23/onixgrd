import {
  ChartColumn, CircleCheck, CloudOff, History, House, LogOut, Moon, Package, Receipt, RefreshCw, ShoppingCart, Sun, Truck,
} from 'lucide-react';
import { useState } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { stockStatus } from './domain/rules';
import { useStore } from './data/StoreProvider';
import { asset } from './data/storage';
import { Button, Modal, Notice } from './ui';
import Setup from './screens/Setup';
import Login from './screens/Login';
import Panel from './screens/Panel';
import Caja from './screens/Caja';
import Cierre from './screens/Cierre';
import Ventas from './screens/Ventas';
import Productos from './screens/Productos';
import Ficha from './screens/Ficha';
import Entradas from './screens/Entradas';
import Kardex from './screens/Kardex';
import type { Permission } from './domain/rules';

const NAV: { to: string; label: string; icon: typeof House; perm?: Permission; badge?: 'low' }[] = [
  { to: '/', label: 'Inicio', icon: House, perm: 'ver_inventario' },
  { to: '/caja', label: 'Caja', icon: ShoppingCart, perm: 'vender' },
  { to: '/productos', label: 'Productos', icon: Package, perm: 'ver_inventario', badge: 'low' },
  { to: '/entradas', label: 'Entradas', icon: Truck, perm: 'recibir_mercancia' },
  { to: '/movimientos', label: 'Movimientos', icon: History, perm: 'ajustar_inventario' },
  { to: '/ventas', label: 'Ventas', icon: Receipt, perm: 'anular_ventas' },
  { to: '/cierre', label: 'Cierre', icon: ChartColumn, perm: 'vender' },
];

export default function App() {
  const { user, can, logout, online, theme, setTheme, state, remote, device } = useStore();
  const loc = useLocation();
  if (remote && typeof device !== 'object') return <><Setup /><Toasts /></>;
  if (!user) return <><Login /><Toasts /></>;

  const low = state.products.filter((p) => p.active && stockStatus(p) !== 'ok').length;
  const inCaja = loc.pathname === '/caja';
  const nav = NAV.filter((n) => !n.perm || can(n.perm));
  const home = can('ver_inventario') && user.role !== 'cajero' ? '/' : '/caja';
  const initials = user.name.replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  return (
    <div className={`app${inCaja ? ' in-caja' : ''}`}>
      <aside className={`ps-side${inCaja ? ' is-collapsed' : ''}`}>
        <div className="ps-side-brand"><img src={asset("plastisof-simbolo.png")} alt="PLASTISOF" />{!inCaja && 'PLASTISOF'}</div>
        <nav className="ps-nav" aria-label="Principal">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} title={inCaja ? n.label : undefined}
              aria-current={(n.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(n.to)) ? 'page' : undefined}>
              <n.icon size={22} aria-hidden />
              {(!inCaja || window.innerWidth <= 900) && <span>{n.label}</span>}
              {!inCaja && n.badge && low > 0 && <span className="ps-nav-count">{low}</span>}
            </NavLink>
          ))}
        </nav>
        {remote && <SyncBadge compact={inCaja} />}
        <div className="ps-side-user">
          <span className="ps-avatar">{initials}</span>
          {!inCaja && <div><b>{user.name}</b>{{ admin: 'Administrador', cajero: 'Cajero', almacen: 'Almacén' }[user.role]}</div>}
        </div>
        <Button variant="ghost" icon={theme === 'dark' ? Sun : Moon} aria-label={theme === 'dark' ? 'Tema claro' : 'Tema oscuro'} title="Cambiar tema"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} style={{ color: 'var(--sidebar-ink-muted)' }} className="hide-sm" />
        <Button variant="ghost" icon={LogOut} aria-label="Salir" title="Salir" onClick={logout} style={{ color: 'var(--sidebar-ink-muted)' }} className="hide-sm" />
      </aside>
      <main className="app-main">
        {!online && (
          <div style={{ padding: '8px 16px' }}>
            <Notice tone="info">Sin conexión. Las ventas se guardan en este equipo y se sincronizan al volver.</Notice>
          </div>
        )}
        {can('anular_ventas') && <Rejected />}
        <Routes>
          <Route path="/" element={user.role === 'cajero' ? <Navigate to="/caja" replace /> : <Panel />} />
          <Route path="/caja" element={can('vender') ? <Caja /> : <Navigate to={home} replace />} />
          <Route path="/cierre" element={can('vender') ? <Cierre /> : <Navigate to={home} replace />} />
          <Route path="/ventas" element={can('anular_ventas') ? <Ventas /> : <Navigate to={home} replace />} />
          <Route path="/productos" element={<Productos />} />
          <Route path="/productos/nuevo" element={can('editar_productos') ? <Ficha /> : <Navigate to="/productos" replace />} />
          <Route path="/productos/:id" element={<Ficha />} />
          <Route path="/productos/:id/kardex" element={<Kardex />} />
          <Route path="/movimientos" element={<Kardex />} />
          <Route path="/entradas" element={can('recibir_mercancia') ? <Entradas /> : <Navigate to={home} replace />} />
          <Route path="*" element={<Navigate to={home} replace />} />
        </Routes>
      </main>
      <Toasts />
    </div>
  );
}

/** Estado de la sincronización con el servidor, en la barra lateral. */
function SyncBadge({ compact }: { compact: boolean }) {
  const { sync, online, syncNow } = useStore();
  const label = !online ? `Sin conexión${sync.pending ? ` · ${sync.pending} por enviar` : ''}`
    : sync.syncing ? 'Sincronizando…'
      : sync.pending ? `${sync.pending} por enviar`
        : 'Sincronizado';
  const Icon = !online ? CloudOff : sync.syncing || sync.pending ? RefreshCw : CircleCheck;
  const when = sync.lastSyncAt ? `última sincronización ${new Date(sync.lastSyncAt).toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit' })}` : 'aún no se ha sincronizado';
  return (
    <button type="button" className="app-sync" title={`${label} · ${when} · toca para sincronizar`} onClick={() => void syncNow()}
      data-state={!online ? 'off' : sync.pending ? 'pending' : 'ok'}>
      <Icon size={18} aria-hidden className={sync.syncing ? 'spin' : undefined} />
      {!compact && <span>{label}</span>}
    </button>
  );
}

/** Operaciones que el servidor rechazó: el administrador las revisa. */
function Rejected() {
  const { state, clearRejected } = useStore();
  const [open, setOpen] = useState(false);
  const list = state.rejected ?? [];
  if (!list.length) return null;
  return (
    <div style={{ padding: '8px 16px' }}>
      <Notice tone="danger" title={`El servidor rechazó ${list.length} operación${list.length > 1 ? 'es' : ''}`}
        action={<Button variant="ghost" onClick={() => setOpen(true)}>Revisar</Button>}>
        No se aplicaron en la base de datos. Revísalas y corrígelas a mano si hace falta.
      </Notice>
      {open && (
        <Modal title="Operaciones rechazadas" onClose={() => setOpen(false)} width={560}
          footer={<Button variant="secondary" onClick={() => { clearRejected(); setOpen(false); }}>Ya las revisé, quitar aviso</Button>}>
          <ul className="app-list">
            {list.map((o) => <li key={o.id}><span><b>{o.label}</b><br /><span className="t-muted">{new Date(o.at).toLocaleString('es-DO')}</span></span><span style={{ color: 'var(--danger)', fontWeight: 700 }}>{o.error}</span></li>)}
          </ul>
        </Modal>
      )}
    </div>
  );
}

function Toasts() {
  const { toasts, dismiss } = useStore();
  return (
    <div className="app-toasts" aria-live="polite">
      {toasts.map((t) => <Notice key={t.id} tone={t.tone} title={t.title} floating onClose={() => dismiss(t.id)}>{t.body}</Notice>)}
    </div>
  );
}
