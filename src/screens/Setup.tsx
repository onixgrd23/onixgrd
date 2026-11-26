import { useEffect, useState } from 'react';
import { asset } from '../data/storage';
import { useStore } from '../data/StoreProvider';
import { deviceSignIn, supa } from '../data/remote';
import { Button, Field, Notice } from '../ui';

/** Configuración del equipo (una sola vez): entra con la cuenta del equipo creada en Supabase. */
export default function Setup() {
  const { device, refreshDevice, unlinkDevice } = useStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [uid, setUid] = useState<string>();

  useEffect(() => {
    if (device === 'unregistered') void supa().auth.getUser().then(({ data }) => setUid(data.user?.id));
  }, [device]);

  if (device === 'checking') {
    return <div className="login"><div className="login-card"><img className="login-logo" src={asset("plastisof-logo.png")} alt="PLASTISOF" /><p className="t-muted">Conectando…</p></div></div>;
  }

  return (
    <div className="login">
      <div className="login-card" style={{ alignItems: 'stretch' }}>
        <img className="login-logo" src={asset("plastisof-logo.png")} alt="PLASTISOF — Distribuidora de desechables" style={{ alignSelf: 'center' }} />
        <h1 className="t-h2" style={{ textAlign: 'center' }}>Configurar este equipo</h1>
        {device === 'unregistered' ? (<>
          <Notice tone="warning" title="Este equipo todavía no está registrado">
            El administrador debe agregarlo en Supabase (tabla <b>devices</b>, ver <b>supabase/setup.sql</b>) con este identificador:
          </Notice>
          <code style={{ display: 'block', padding: 12, borderRadius: 10, background: 'var(--surface-muted)', wordBreak: 'break-all', fontSize: 14 }}>{uid ?? '…'}</code>
          <Button size="lg" onClick={() => void refreshDevice()}>Ya lo registré, revisar</Button>
          <Button variant="ghost" onClick={() => void unlinkDevice()}>Usar otra cuenta</Button>
        </>) : (
          <form style={{ display: 'flex', flexDirection: 'column', gap: 16 }} onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true); setError(undefined);
            const err = await deviceSignIn(email, password);
            setBusy(false);
            if (err) setError(err); else await refreshDevice();
          }}>
            <p className="t-muted" style={{ margin: 0 }}>Solo se hace una vez por equipo. Usa la cuenta del equipo (por ejemplo caja1@…) que el dueño creó en Supabase. Después cada persona entra con su PIN.</p>
            <Field label="Correo del equipo" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <Field label="Contraseña" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} error={error} />
            <Button type="submit" size="lg" disabled={busy}>{busy ? 'Entrando…' : 'Conectar equipo'}</Button>
          </form>
        )}
      </div>
    </div>
  );
}
