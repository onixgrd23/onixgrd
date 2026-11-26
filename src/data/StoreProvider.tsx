import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { can, type Permission } from '../domain/rules';
import type { User } from '../domain/types';
import { seedState } from './seed';
import { BusinessError, type AppState } from './store';

// Versión inicial: los datos se guardan en este equipo (localStorage) para funcionar sin conexión.
// Paso siguiente: sincronizar con Supabase (ver supabase/schema.sql y README.md).
const KEY = 'plastisof:v1';

function load(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as AppState;
      if (s.version === 1) return s;
    }
  } catch { /* datos dañados: se vuelve a los de ejemplo */ }
  return seedState();
}

export interface Toast { id: number; tone: 'success' | 'danger' | 'warning' | 'info'; title: string; body?: string }

interface Ctx {
  state: AppState;
  user?: User;
  online: boolean;
  theme: 'light' | 'dark';
  toasts: Toast[];
  /** Ejecuta una operación del store. Si falla por una regla del negocio, muestra el aviso y devuelve false. */
  run(fn: (s: AppState) => AppState): boolean;
  login(userId: string, pin: string): boolean;
  logout(): void;
  verifyAdmin(pin: string): User | undefined;
  can(p: Permission): boolean;
  toast(t: Omit<Toast, 'id'>): void;
  dismiss(id: number): void;
  setTheme(t: 'light' | 'dark'): void;
  resetDemo(): void;
}

const StoreCtx = createContext<Ctx | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(load);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [userId, setUserId] = useState<string | undefined>(() => sessionStorage.getItem('plastisof:user') ?? undefined);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [theme, setThemeState] = useState<'light' | 'dark'>(() => (localStorage.getItem('plastisof:theme') as 'dark') ?? 'light');
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(state)); }, [state]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('plastisof:theme', theme);
  }, [theme]);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  const toast = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x, { ...t, id }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), t.tone === 'danger' ? 7000 : 4000);
  }, []);

  const run = useCallback((fn: (s: AppState) => AppState) => {
    try {
      const next = fn(stateRef.current);
      stateRef.current = next;
      setState(next);
      return true;
    } catch (e) {
      if (e instanceof BusinessError) { toast({ tone: 'danger', title: e.message }); return false; }
      throw e;
    }
  }, [toast]);

  const user = state.users.find((u) => u.id === userId);

  const value = useMemo<Ctx>(() => ({
    state, user, online, theme, toasts, run, toast,
    login(id, pin) {
      const u = state.users.find((x) => x.id === id);
      if (!u || u.pin !== pin) return false;
      sessionStorage.setItem('plastisof:user', u.id);
      setUserId(u.id);
      return true;
    },
    logout() { sessionStorage.removeItem('plastisof:user'); setUserId(undefined); },
    verifyAdmin: (pin) => state.users.find((u) => u.role === 'admin' && u.pin === pin),
    can: (p) => can(user?.role, p),
    dismiss: (id) => setToasts((x) => x.filter((y) => y.id !== id)),
    setTheme: setThemeState,
    resetDemo() { const s = seedState(); stateRef.current = s; setState(s); },
  }), [state, user, online, theme, toasts, run, toast]);

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

export function useStore() {
  const c = useContext(StoreCtx);
  if (!c) throw new Error('useStore fuera de StoreProvider');
  return c;
}
