// Qué dispositivo y navegador es (solo en el navegador; en el servidor todo
// da false). Lo usan compartir fotos (share-image.ts) y los avisos push.

/** ¿Es un teléfono o tablet (se maneja con el dedo)? */
export function isTouchDevice(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches
  );
}

/** iPhone / iPad (el iPad moderno se presenta como Mac con pantalla táctil). */
export function isAppleMobile(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  );
}

/** ¿La web se abrió desde el ícono de la pantalla de inicio (instalada)? */
export function isStandaloneApp(): boolean {
  if (typeof window === "undefined") return false;
  const viaMedia =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const viaSafari =
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return viaMedia || viaSafari;
}

/**
 * Versión de iOS / iPadOS ("17.4" → [17, 4]); null si no se sabe. El iPad que
 * se presenta como Mac no dice la versión del sistema: se toma la de Safari,
 * que va a la par.
 */
export function appleOsVersion(): [number, number] | null {
  if (typeof navigator === "undefined") return null;
  const ua = navigator.userAgent;
  const m = /OS (\d+)_(\d+)/.exec(ua) ?? /Version\/(\d+)\.(\d+)/.exec(ua);
  return m ? [Number(m[1]), Number(m[2])] : null;
}
