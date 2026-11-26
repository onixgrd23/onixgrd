// Acceso seguro al almacenamiento del navegador: en ventanas privadas o vistas embebidas
// puede no estar disponible, y la app debe seguir funcionando.
function safe(kind: 'local' | 'session') {
  const get = () => { try { return kind === 'local' ? window.localStorage : window.sessionStorage; } catch { return undefined; } };
  return {
    get(key: string): string | null { try { return get()?.getItem(key) ?? null; } catch { return null; } },
    /** Devuelve false si no se pudo guardar (sin almacenamiento o espacio lleno). */
    set(key: string, value: string): boolean { try { get()?.setItem(key, value); return true; } catch { return false; } },
    remove(key: string) { try { get()?.removeItem(key); } catch { /* sin almacenamiento */ } },
  };
}
export const local = safe('local');
export const session = safe('session');

/** Versión de vista previa (artefacto): sin impresión del navegador ni rutas en la barra de direcciones. */
export const PREVIEW = import.meta.env.VITE_PREVIEW === '1';

/** Ruta de un archivo de /public que funciona tanto en la raíz del sitio como en una subcarpeta. */
export const asset = (name: string) => `${import.meta.env.BASE_URL}${name}`;
