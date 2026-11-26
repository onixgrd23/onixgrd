import { useState } from 'react';
import { useStore } from '../data/StoreProvider';
import { PinPad } from '../ui';

const ROLE = { admin: 'Administrador', cajero: 'Cajero', almacen: 'Almacén' };

export default function Login() {
  const { state, login } = useStore();
  const [userId, setUserId] = useState(state.users.find((u) => u.role === 'cajero')?.id ?? state.users[0].id);
  const [error, setError] = useState<string>();
  const [tries, setTries] = useState(0);

  return (
    <div className="login">
      <div className="login-card">
        <img className="login-logo" src="/plastisof-logo.png" alt="PLASTISOF — Distribuidora de desechables" />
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
          onComplete={(pin) => {
            if (!login(userId, pin)) { setError('PIN incorrecto. Intenta de nuevo.'); setTries((t) => t + 1); }
          }} />
        <p className="t-muted" style={{ margin: 0, textAlign: 'center' }}>Datos de prueba · PIN: Administrador 0000 · Caja 1111 · Almacén 2222</p>
      </div>
    </div>
  );
}
