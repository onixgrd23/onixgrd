// Componentes del sistema de diseño PLASTISOF (mismas clases que el sistema publicado: src/styles/components.css).
import {
  Boxes, CircleCheck, Delete, Minus, Package, Pause, Plus, TriangleAlert, WifiOff, X, type LucideIcon,
} from 'lucide-react';
import { forwardRef, useEffect, useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { money, units as fmtUnits, type StockStatus } from '../domain/rules';

const cx = (...c: (string | false | undefined | null)[]) => c.filter(Boolean).join(' ');

// ---------- Button ----------
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'md' | 'lg' | 'cta';
  icon?: LucideIcon;
  block?: boolean;
}
export function Button({ variant = 'primary', size = 'md', icon: Icon, block, className, children, type = 'button', ...rest }: ButtonProps) {
  const iconOnly = Icon && children == null;
  return (
    <button type={type} {...rest}
      className={cx('ps-btn', `ps-btn-${variant}`, size !== 'md' && `ps-btn-${size}`, block && 'ps-btn-block', iconOnly && 'ps-btn-icononly', className)}>
      {Icon && <Icon size={size === 'cta' ? 26 : 20} strokeWidth={2} aria-hidden />}
      {children}
    </button>
  );
}

// ---------- StatusBadge ----------
type BadgeStatus = StockStatus | 'wholesale' | 'pending';
const BADGE: Record<BadgeStatus, [string, LucideIcon]> = {
  ok: ['En existencia', CircleCheck], low: ['Bajo', TriangleAlert], out: ['Agotado', X],
  wholesale: ['Precio mayor', Boxes], pending: ['En espera', Pause],
};
export function StatusBadge({ status, children }: { status: BadgeStatus; children?: ReactNode }) {
  const [label, Icon] = BADGE[status];
  return <span className={`ps-badge ps-badge-${status}`}><Icon size={14} strokeWidth={2.5} aria-hidden />{children ?? label}</span>;
}

// ---------- Field ----------
export interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'prefix'> {
  label?: string; hint?: string; error?: string; success?: string;
  prefix?: string; suffix?: string; icon?: LucideIcon; size?: 'md' | 'lg';
}
export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field({ label, hint, error, success, prefix, suffix, icon: Icon, size, className, id, ...rest }, ref) {
  const auto = useId();
  const fid = id ?? auto;
  const msg = error || success || hint;
  return (
    <div className={cx('ps-field', error && 'is-error', className)}>
      {label && <label className="ps-field-label" htmlFor={fid}>{label}</label>}
      <div className={cx('ps-input', size === 'lg' && 'ps-input-lg')}>
        {Icon && <Icon size={20} aria-hidden />}
        {prefix && <span className="ps-input-affix">{prefix}</span>}
        <input ref={ref} id={fid} aria-invalid={error ? true : undefined} {...rest} />
        {suffix && <span className="ps-input-affix">{suffix}</span>}
      </div>
      {msg && <div className={cx('ps-field-hint', success && !error && 'ps-field-hint-ok')} role={error ? 'alert' : undefined}>{msg}</div>}
    </div>
  );
});

export function Select({ label, children, ...rest }: { label: string } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <div className="ps-field">
      <label className="ps-field-label" htmlFor={id}>{label}</label>
      <div className="ps-input"><select id={id} className="ps-select" {...rest}>{children}</select></div>
    </div>
  );
}

// ---------- PinPad ----------
export function PinPad({ length = 4, onComplete, error, resetKey }: { length?: number; onComplete(pin: string): void; error?: string; resetKey?: unknown }) {
  const [val, setVal] = useState('');
  useEffect(() => setVal(''), [resetKey]);
  const press = (k: string) => {
    if (val.length >= length) return;
    const v = val + k;
    setVal(v);
    if (v.length === length) setTimeout(() => onComplete(v), 120);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') setVal((v) => v.slice(0, -1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return (
    <div className={cx('ps-pin', error && 'is-error')}>
      <div className="ps-pin-dots" role="status" aria-label={`${val.length} de ${length} dígitos`}>
        {Array.from({ length }, (_, i) => <span key={i} className={cx('ps-pin-dot', i < val.length && 'is-on')} />)}
      </div>
      <div className="ps-pin-msg" role="alert">{error ?? ''}</div>
      <div className="ps-pin-keys">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => <button key={k} type="button" className="ps-key" onClick={() => press(k)}>{k}</button>)}
        <button type="button" className="ps-key ps-key-quiet" style={{ fontSize: 15 }} onClick={() => setVal('')}>Borrar</button>
        <button type="button" className="ps-key" onClick={() => press('0')}>0</button>
        <button type="button" className="ps-key ps-key-quiet" aria-label="Borrar un dígito" onClick={() => setVal((v) => v.slice(0, -1))}><Delete size={26} /></button>
      </div>
    </div>
  );
}

// ---------- CategoryTabs ----------
export function CategoryTabs<T extends string>({ categories, value, onChange }: { categories: { id: T; label: string; count?: number }[]; value: T; onChange(v: T): void }) {
  return (
    <div className="ps-tabs" role="tablist" aria-label="Categorías">
      {categories.map((c) => (
        <button key={c.id} type="button" role="tab" className="ps-tab" aria-selected={c.id === value} onClick={() => onChange(c.id)}>
          {c.label}{c.count != null && <span className="ps-tab-count">{c.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------- ModeToggle ----------
export function ModeToggle({ value, onChange }: { value: 'detalle' | 'mayor'; onChange(v: 'detalle' | 'mayor'): void }) {
  return (
    <div className="ps-mode" role="radiogroup" aria-label="Modalidad de venta">
      <button type="button" role="radio" aria-checked={value === 'detalle'} onClick={() => onChange('detalle')}>Detalle</button>
      <button type="button" role="radio" className="is-mayor" aria-checked={value === 'mayor'} onClick={() => onChange('mayor')}>Por mayor</button>
    </div>
  );
}

// ---------- QtyStepper ----------
export function QtyStepper({ value, onChange, min = 1, max, size }: { value: number; onChange(v: number): void; min?: number; max?: number; size?: 'md' | 'lg' }) {
  return (
    <div className={cx('ps-step', size === 'lg' && 'ps-step-lg')}>
      <button type="button" aria-label="Quitar uno" disabled={value <= min} onClick={() => onChange(value - 1)}><Minus size={20} strokeWidth={2.5} /></button>
      <input className="ps-step-val" inputMode="numeric" aria-label="Cantidad" value={value}
        onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, ''), 10); if (!isNaN(n) && n >= min && (max == null || n <= max)) onChange(n); }} />
      <button type="button" aria-label="Agregar uno" disabled={max != null && value >= max} onClick={() => onChange(value + 1)}><Plus size={20} strokeWidth={2.5} /></button>
    </div>
  );
}

// ---------- ProductCard ----------
export function ProductCard({ name, presentation, price, stock, status, image, disabled, onAdd }: {
  name: string; presentation?: string; price: number; stock: number; status: StockStatus; image?: string; disabled?: boolean; onAdd(): void;
}) {
  const out = status === 'out';
  return (
    <button type="button" className={cx('ps-card', `is-${status}`)} disabled={disabled} aria-disabled={disabled} onClick={disabled ? undefined : onAdd}>
      <div className="ps-card-photo">{image ? <img src={image} alt="" /> : <Package size={32} strokeWidth={1.5} aria-hidden />}</div>
      {status !== 'ok' && <StatusBadge status={status} />}
      <div><div className="ps-card-name">{name}</div>{presentation && <div className="ps-card-pres">{presentation}</div>}</div>
      <div className="ps-card-foot">
        <div className="ps-card-price">{money(price)}</div>
        <div className="ps-card-stock">{out ? 'Sin existencia' : 'Quedan'}<b>{fmtUnits(stock)} u.</b></div>
      </div>
    </button>
  );
}

// ---------- Notice ----------
const NOTICE_ICON = { success: CircleCheck, warning: TriangleAlert, danger: TriangleAlert, info: WifiOff };
export function Notice({ tone = 'info', title, children, icon, floating, onClose, action }: {
  tone?: 'success' | 'warning' | 'info' | 'danger'; title?: string; children?: ReactNode; icon?: LucideIcon; floating?: boolean; onClose?(): void; action?: ReactNode;
}) {
  const Icon = icon ?? NOTICE_ICON[tone];
  return (
    <div className={cx('ps-notice', `ps-notice-${tone}`, floating && 'ps-notice-floating')} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon size={20} className="ps-icon" aria-hidden />
      <div className="ps-notice-body">{title && <div className="ps-notice-title">{title}</div>}{children}</div>
      {action}
      {onClose && <Button variant="ghost" icon={X} className="ps-notice-close" aria-label="Cerrar" onClick={onClose} />}
    </div>
  );
}

// ---------- MetricCard ----------
export function MetricCard({ label, value, icon: Icon, foot, tone, onClick }: { label: string; value: ReactNode; icon?: LucideIcon; foot?: string; tone?: 'warning'; onClick?(): void }) {
  return (
    <div className={cx('ps-metric', tone && `is-${tone}`, onClick && 'is-link')} onClick={onClick} role={onClick ? 'link' : undefined} tabIndex={onClick ? 0 : undefined}>
      <div className="ps-metric-head"><span>{label}</span>{Icon && <Icon size={20} aria-hidden />}</div>
      <div className="ps-metric-val">{value}</div>
      {foot && <div className="ps-metric-foot">{foot}</div>}
    </div>
  );
}

// ---------- Modal ----------
export function Modal({ title, onClose, children, width = 520, footer }: { title: string; onClose(): void; children: ReactNode; width?: number; footer?: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="app-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="app-modal" role="dialog" aria-modal="true" aria-label={title} style={{ maxWidth: width }}>
        <div className="app-modal-head">
          <h2 className="t-h2">{title}</h2>
          <Button variant="ghost" icon={X} aria-label="Cerrar" onClick={onClose} />
        </div>
        <div className="app-modal-body">{children}</div>
        {footer && <div className="app-modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="app-empty">
      <Icon size={32} strokeWidth={1.5} aria-hidden />
      <div className="t-h3">{title}</div>
      {children}
    </div>
  );
}
