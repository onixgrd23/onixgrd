import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { checkPin } from '../domain/pin';
import { can, type Permission } from '../domain/rules';
import type { User } from '../domain/types';
import { currentDevice, deviceSignOut, pullSnapshot, pushOp, remoteConfigured, subscribeChanges, type Device } from './remote';
import { seedState } from './seed';
import { BusinessError, type AppState } from './store';
import { emptyRemoteState, flushOutbox, mergeSnapshot } from './sync';
import { local, session } from './storage';

// Modo local (sin variables de Supabase): datos de prueba guardados solo en este equipo.
// Modo en línea: los datos vienen de Supabase; este equipo guarda una copia para seguir
// vendiendo sin conexión y envía la cola de operaciones cuando vuelve.
const KEY = remoteConfigured ? 'plastisof:remote:v1' : 'plastisof:v1';
const SYNC_EVERY_MS = 30_000;

function load(): AppState {
  try {
    const raw = local.get(KEY);
    if (raw) {
      const s = JSON.parse(raw) as AppState;
      if (s.version === 1) return s;
    }
  } catch { /* datos dañados */ }
  return remoteConfigured ? emptyRemoteState() : { ...seedState(), mode: 'local' };
}

export interface Toast { id: number; tone: 'success' | 'danger' | 'warning' | 'info'; title: string; body?: string }

export type DeviceState = 'checking' | 'signed-out' | 'unregistered' | Device;

export interface SyncStatus { pending: number; syncing: boolean; lastSyncAt?: string; reachable: boolean }

interface Ctx {
  state: AppState;
  user?: User;
  online: boolean;
  remote: boolean;
  device: DeviceState;
  sync: SyncStatus;
  theme: 'light' | 'dark';
  toasts: Toast[];
  /** Ejecuta una operación del store. Si falla por una regla del negocio, muestra el aviso y devuelve false. */
  run(fn: (s: AppState) => AppState): boolean;
  /** Envía ya la cola y descarga lo último del servidor. Devuelve false si no hubo conexión. */
  syncNow(): Promise<boolean>;
  login(userId: string, pin: string): Promise<boolean>;
  logout(): void;
  verifyAdmin(pin: string): Promise<User | undefined>;
  can(p: Permission): boolean;
  toast(t: Omit<Toast, 'id'>): void;
  dismiss(id: number): void;
  setTheme(t: 'light' | 'dark'): void;
  resetDemo(): void;
  refreshDevice(): Promise<void>;
  unlinkDevice(): Promise<void>;
  clearRejected(): void;
}

const StoreCtx = createContext<Ctx | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(load);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [userId, setUserId] = useState<string | undefined>(() => session.get('plastisof:user') ?? undefined);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [reachable, setReachable] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [device, setDevice] = useState<DeviceState>(remoteConfigured ? 'checking' : { id: 'local', code: '', name: 'Este equipo' });
  const [theme, setThemeState] = useState<'light' | 'dark'>(() => {
    const saved = local.get('plastisof:theme');
    if (saved === 'light' || saved === 'dark') return saved;
    const host = document.documentElement.dataset.theme;
    if (host === 'light' || host === 'dark') return host;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  const themeChosen = useRef(local.get('plastisof:theme') !== null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const syncLock = useRef<Promise<boolean> | null>(null);

  const apply = useCallback((fn: (s: AppState) => AppState) => {
    const next = fn(stateRef.current);
    stateRef.current = next;
    setState(next);
  }, []);

  const warnedFull = useRef(false);
  useEffect(() => {
    if (!local.set(KEY, JSON.stringify(state)) && !warnedFull.current) {
      warnedFull.current = true;
      toast({ tone: 'warning', title: 'El almacenamiento de este equipo está lleno', body: 'Los últimos cambios podrían no conservarse al recargar. Conecta la base de datos en línea para guardar las fotos en el servidor.' });
    }
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    if (themeChosen.current) local.set('plastisof:theme', theme);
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

  // ---------- Sincronización ----------
  const deviceCode = typeof device === 'object' ? device.code : undefined;

  const syncNow = useCallback(async (): Promise<boolean> => {
    if (!remoteConfigured || !deviceCode) return false;
    if (syncLock.current) return syncLock.current;
    const job = (async () => {
      setSyncing(true);
      try {
        const before = stateRef.current.rejected?.length ?? 0;
        const r = await flushOutbox(() => stateRef.current, apply, pushOp);
        const after = stateRef.current.rejected?.length ?? 0;
        if (after > before) toast({ tone: 'danger', title: 'El servidor rechazó una operación', body: stateRef.current.rejected![after - 1].error });
        if (r === 'offline') { setReachable(false); return false; }
        const snap = await pullSnapshot(deviceCode);
        apply((s) => mergeSnapshot(s, snap));
        setReachable(true);
        return true;
      } catch {
        setReachable(false);
        return false;
      } finally {
        setSyncing(false);
        syncLock.current = null;
      }
    })();
    syncLock.current = job;
    return job;
  }, [apply, deviceCode, toast]);

  const refreshDevice = useCallback(async () => {
    if (!remoteConfigured) return;
    try {
      const d = await currentDevice();
      setDevice(d);
      if (typeof d === 'object' && stateRef.current.deviceCode !== d.code) {
        // Equipo nuevo o cambiado: se empieza con los datos del servidor (sin datos de otro equipo).
        apply((s) => (s.outbox?.length ? { ...s, deviceCode: d.code } : emptyRemoteState(d.code)));
      }
    } catch {
      // Sin conexión al abrir: si este equipo ya estaba configurado, sigue trabajando con su copia.
      const code = stateRef.current.deviceCode;
      setDevice(code ? { id: 'offline', code, name: code } : 'signed-out');
      setReachable(false);
    }
  }, [apply]);

  useEffect(() => { void refreshDevice(); }, [refreshDevice]);

  // Sincroniza al configurar el equipo, al volver la conexión, cada 30 s y cuando otro equipo cambia algo.
  useEffect(() => {
    if (!remoteConfigured || !deviceCode) return;
    void syncNow();
    const t = setInterval(() => { if (navigator.onLine) void syncNow(); }, SYNC_EVERY_MS);
    let debounce: ReturnType<typeof setTimeout>;
    let unsub = () => {};
    try { unsub = subscribeChanges(() => { clearTimeout(debounce); debounce = setTimeout(() => void syncNow(), 800); }); } catch { /* sin tiempo real */ }
    return () => { clearInterval(t); clearTimeout(debounce); unsub(); };
  }, [deviceCode, syncNow]);
  useEffect(() => { if (online && deviceCode) void syncNow(); }, [online, deviceCode, syncNow]);

  const run = useCallback((fn: (s: AppState) => AppState) => {
    try {
      apply(fn);
      if (remoteConfigured && navigator.onLine) setTimeout(() => void syncNow(), 0);
      return true;
    } catch (e) {
      if (e instanceof BusinessError) { toast({ tone: 'danger', title: e.message }); return false; }
      throw e;
    }
  }, [apply, syncNow, toast]);

  const user = state.users.find((u) => u.id === userId);

  const value = useMemo<Ctx>(() => ({
    state, user, online: online && reachable, remote: remoteConfigured, device, theme, toasts, run, toast, syncNow,
    sync: { pending: state.outbox?.length ?? 0, syncing, lastSyncAt: state.lastSyncAt, reachable },
    async login(id, pin) {
      const u = state.users.find((x) => x.id === id);
      if (!u || !(await checkPin(u, pin))) return false;
      session.set('plastisof:user', u.id);
      setUserId(u.id);
      return true;
    },
    logout() { session.remove('plastisof:user'); setUserId(undefined); },
    async verifyAdmin(pin) {
      for (const u of state.users.filter((x) => x.role === 'admin')) if (await checkPin(u, pin)) return u;
      return undefined;
    },
    can: (p) => can(user?.role, p),
    dismiss: (id) => setToasts((x) => x.filter((y) => y.id !== id)),
    setTheme(t) { themeChosen.current = true; setThemeState(t); },
    resetDemo() { const s = { ...seedState(), mode: 'local' as const }; stateRef.current = s; setState(s); },
    refreshDevice,
    async unlinkDevice() {
      await deviceSignOut();
      session.remove('plastisof:user');
      setUserId(undefined);
      if (!stateRef.current.outbox?.length) apply(() => emptyRemoteState());
      setDevice('signed-out');
    },
    clearRejected() { apply((s) => ({ ...s, rejected: [] })); },
  }), [state, user, online, reachable, device, theme, toasts, run, toast, syncNow, syncing, refreshDevice, apply]);

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

export function useStore() {
  const c = useContext(StoreCtx);
  if (!c) throw new Error('useStore fuera de StoreProvider');
  return c;
}
