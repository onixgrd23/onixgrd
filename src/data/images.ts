// Fotos de productos: se reducen en el equipo antes de guardarlas para que el catálogo
// cargue rápido en la caja (máx. 640 px por lado, WebP o JPEG ~30–60 KB).

export const MAX_SIDE = 640;
const MAX_INPUT_BYTES = 20 * 1024 * 1024;

export class ImageError extends Error {}

export async function compressImage(file: Blob, maxSide = MAX_SIDE): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new ImageError('El archivo no es una imagen. Usa una foto JPG, PNG o WebP.');
  if (file.size > MAX_INPUT_BYTES) throw new ImageError('La imagen pesa más de 20 MB. Usa una foto más liviana.');
  let bitmap: ImageBitmap | HTMLImageElement;
  try {
    bitmap = typeof createImageBitmap === 'function' ? await createImageBitmap(file) : await loadImg(file);
  } catch {
    throw new ImageError('No se pudo leer la imagen. Prueba con otra foto (JPG o PNG).');
  }
  const w = 'naturalWidth' in bitmap ? bitmap.naturalWidth : bitmap.width;
  const h = 'naturalHeight' in bitmap ? bitmap.naturalHeight : bitmap.height;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff'; // fondo blanco para PNG con transparencia
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if ('close' in bitmap) bitmap.close();
  const webp = await toBlob(canvas, 'image/webp', 0.82);
  if (webp && webp.type === 'image/webp') return webp;
  const jpeg = await toBlob(canvas, 'image/jpeg', 0.85);
  if (!jpeg) throw new ImageError('No se pudo procesar la imagen.');
  return jpeg;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new ImageError('No se pudo leer la imagen.'));
    r.readAsDataURL(blob);
  });
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function loadImg(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('img')); };
    img.src = url;
  });
}
