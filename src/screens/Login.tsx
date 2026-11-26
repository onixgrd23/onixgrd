import { useState } from 'react';
import { asset } from '../data/storage';
import { useStore } from '../data/StoreProvider';
import { Button, Modal, PinPad } from '../ui';

const ROLE = { admin: 'Administrador', cajero: 'Cajero', almacen: 'Almacén' };

export default function Login() {
  const { state, login, remote, device, syncNow, unlinkDevice, sync } = useStore();
  const [picked, setUserId] = useState<string>();
  const userId = picked ?? state.users.find((u) => u.role === 'cajero')?.id ?? state.users[0]?.id;
  const [error, setError] = useState<string>();
  const [tries, setTries] = useState(0);
  const [unlinking, setUnlinking] = useState(false);

  return (
    <div className="login">
      {state.users.length === 0 ? (
        <div className="login-card">
          <img className="login-logo" src={asset("plastisof-logo.png")} alt="PLASTISOF" />
          <p className="t-muted" style={{ textAlign: 'center' }}>{sync.syncing ? 'Descargando datos del servidor…' : 'No se pudieron descargar los datos. Revisa la conexión, y que en Supabase existan personas (supabase/setup.sql).'}</p>
          <Button onClick={() => void syncNow()} disabled={sync.syncing}>Reintentar</Button>
        </div>
      ) : (
      <div className="login-card">
        <img className="login-logo" src={asset("plastisof-logo.png")} alt="PLASTISOF — Distribuidora de desechables" />
        <div style={{ width: '100%' }}>
          <div className="ps-field-label" style={{ marginBottom: 8 }}>¿Quién eres?</div>
          <div className="app-seg">
            {state.users.map((u) => (
              <button key={u.id} type="button" aria-pressed={u.id === userId} onClick={() => { setUserId(u.id); setError(undefined); }}>
                {u.name}<span className="t-muted">{ROLE[u.role]}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="t-h3">Escribe tu PIN</div>
        <PinPad resetKey={`${userId}-${tries}`} error={error}
          onComplete={async (pin) => {
            if (!userId || !(await login(userId, pin))) { setError('PIN incorrecto. Intenta de nuevo.'); setTries((t) => t + 1); }
          }} />
        {remote ? (
          <p className="t-muted" style={{ margin: 0, textAlign: 'center' }}>
            Equipo {typeof device === 'object' ? `${device.name} (${device.code})` : ''} ·{' '}
            <a href="#" onClick={(e) => { e.preventDefault(); setUnlinking(true); }}>Desconectar equipo</a>
          </p>
        ) : (
          <p className="t-muted" style={{ margin: 0, textAlign: 'center' }}>Datos de prueba · PIN: Administrador 0000 · Caja 1111 · Almacén 2222</p>
        )}
      </div>
      )}
      {unlinking && (
        <Modal title="Desconectar este equipo" onClose={() => setUnlinking(false)} width={440}
          footer={sync.pending ? <Button onClick={() => setUnlinking(false)}>Entendido</Button> : <>
            <Button variant="secondary" onClick={() => setUnlinking(false)}>Volver</Button>
            <Button variant="danger" onClick={() => { setUnlinking(false); void unlinkDevice(); }}>Desconectar</Button>
          </>}>
          <p style={{ margin: 0 }}>{sync.pending
            ? `Hay ${sync.pending} operaciones sin enviar. Conéctate y espera a que se sincronicen antes de desconectar el equipo.`
            : 'El equipo dejará de estar conectado a PLASTISOF. Para volver a usarlo hará falta el correo y la contraseña del equipo.'}</p>
        </Modal>
      )}
    </div>
  );
}
