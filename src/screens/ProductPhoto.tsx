import { ImagePlus, Package, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useStore } from '../data/StoreProvider';
import { blobToDataUrl, compressImage, ImageError } from '../data/images';
import { RejectedError, uploadProductImage } from '../data/remote';
import { Button } from '../ui';

/**
 * Foto del producto: subir desde la computadora, tomarla con la cámara del celular,
 * arrastrarla o pegarla (Ctrl+V). Se reduce en el equipo antes de guardarla.
 * En línea se sube a Supabase Storage; en modo de prueba queda guardada en el equipo.
 */
export function ProductPhoto({ productId, value, onChange, editable, name }: {
  productId: string; value?: string; onChange(url: string | undefined): void; editable: boolean; name: string;
}) {
  const { remote, online } = useStore();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [over, setOver] = useState(false);

  async function take(file: File | Blob | null | undefined) {
    if (!file || !editable || busy) return;
    setError(undefined);
    if (remote && !online) { setError('Para subir la foto hace falta conexión.'); return; }
    setBusy(true);
    try {
      const small = await compressImage(file);
      onChange(remote ? await uploadProductImage(productId, small) : await blobToDataUrl(small));
    } catch (e) {
      setError(e instanceof ImageError || e instanceof RejectedError ? e.message : 'No se pudo subir la foto. Revisa la conexión e intenta de nuevo.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  // Pegar una imagen copiada (Ctrl+V) mientras la ficha está abierta.
  useEffect(() => {
    if (!editable) return;
    const onPaste = (e: ClipboardEvent) => {
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
      if (item) { e.preventDefault(); void take(item.getAsFile()); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  return (
    <div className="photo">
      <div className={`photo-frame${over ? ' is-over' : ''}${busy ? ' is-busy' : ''}`}
        onDragOver={(e) => { if (editable) { e.preventDefault(); setOver(true); } }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files?.[0]); }}>
        {value
          ? <img src={value} alt={`Foto de ${name || 'producto'}`} />
          : editable
            ? <button type="button" className="photo-empty" onClick={() => inputRef.current?.click()} disabled={busy}><ImagePlus size={40} strokeWidth={1.5} aria-hidden /><span>Sin foto · toca para agregar</span></button>
            : <div className="photo-empty"><Package size={40} strokeWidth={1.5} aria-hidden /><span>Sin foto</span></div>}
        {busy && <div className="photo-busy" role="status">Procesando foto…</div>}
      </div>
      {editable && (
        <div className="photo-actions">
          <input ref={inputRef} id={inputId} type="file" accept="image/*" hidden onChange={(e) => void take(e.target.files?.[0])} />
          <Button variant="secondary" icon={ImagePlus} disabled={busy} onClick={() => inputRef.current?.click()}>
            {value ? 'Cambiar foto' : 'Agregar foto'}
          </Button>
          {value && <Button variant="ghost" icon={Trash2} disabled={busy} aria-label="Quitar foto" title="Quitar foto" onClick={() => { setError(undefined); onChange(undefined); }} />}
        </div>
      )}
      {error ? <div className="ps-field-hint" role="alert" style={{ color: 'var(--danger)', fontWeight: 700 }}>{error}</div>
        : editable && <div className="ps-field-hint">JPG, PNG o WebP. También puedes arrastrarla o pegarla aquí; en el celular, tomarla con la cámara.</div>}
    </div>
  );
}
