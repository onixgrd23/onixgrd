import {
  ChartColumn, History, House, LogOut, Moon, Package, Receipt, ShoppingCart, Sun, Truck,
} from 'lucide-react';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { stockStatus } from './domain/rules';
import { useStore } from './data/StoreProvider';
import { Button, Notice } from './ui';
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
  const { user, can, logout, online, theme, setTheme, state } = useStore();
  const loc = useLocation();
  if (!user) return <><Login /><Toasts /></>;

  const low = state.products.filter((p) => p.active && stockStatus(p) !== 'ok').length;
  const inCaja = loc.pathname === '/caja';
  const nav = NAV.filter((n) => !n.perm || can(n.perm));
  const home = can('ver_inventario') && user.role !== 'cajero' ? '/' : '/caja';
  const initials = user.name.replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  return (
    <div className={`app${inCaja ? ' in-caja' : ''}`}>
      <aside className={`ps-side${inCaja ? ' is-collapsed' : ''}`}>
        <div className="ps-side-brand"><img src="/plastisof-simbolo.png" alt="PLASTISOF" />{!inCaja && 'PLASTISOF'}</div>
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

function Toasts() {
  const { toasts, dismiss } = useStore();
  return (
    <div className="app-toasts" aria-live="polite">
      {toasts.map((t) => <Notice key={t.id} tone={t.tone} title={t.title} floating onClose={() => dismiss(t.id)}>{t.body}</Notice>)}
    </div>
  );
}
