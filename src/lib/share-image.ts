/**
 * Compartir una FOTO como imagen de verdad (pedido de Ale, 2026-12-06: "que
 * cuando reenvío la imagen se reenvíe la imagen, no un link").
 *
 * Un link de WhatsApp (wa.me) solo puede llevar texto, así que la foto viaja
 * por otro lado:
 *  - En el celular, por la hoja de compartir del teléfono (`navigator.share`
 *    con un archivo): se elige WhatsApp y llega la foto con su comentario.
 *  - En la compu, al portapapeles: se pega en el chat con Ctrl+V.
 *
 * Las fotos están guardadas en WebP y WhatsApp no siempre lo acepta como foto:
 * se convierten acá mismo, en el navegador, a JPG (compartir) o PNG (lo único
 * que admite el portapapeles). Solo corre en el navegador.
 */

/** Lado mayor de la foto que sale (WhatsApp la vuelve a comprimir igual). */
const MAX_SIDE = 1600;
/** Fotos convertidas que se guardan por si se vuelve a tocar el botón. */
const CACHE_SIZE = 6;

type Format = "jpeg" | "png";

const cache = new Map<string, Promise<Blob>>();

async function convert(url: string, format: Format): Promise<Blob> {
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error(`No se pudo bajar la foto (${res.status})`);
  const bitmap = await createImageBitmap(await res.blob());
  try {
    const ratio = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * ratio));
    const height = Math.max(1, Math.round(bitmap.height * ratio));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Sin canvas");
    if (format === "jpeg") {
      // El JPG no tiene transparencia: sin fondo, lo transparente sale negro.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, format === "jpeg" ? "image/jpeg" : "image/png", 0.9),
    );
    if (!blob) throw new Error("No se pudo convertir la foto");
    return blob;
  } finally {
    bitmap.close();
  }
}

/**
 * La foto de `url` convertida a JPG o PNG. Se puede llamar antes del toque
 * (al apoyar el dedo) para que al soltarlo ya esté lista: los navegadores
 * solo dejan compartir o copiar "a continuación" de un toque.
 */
export function prepareImage(url: string, format: Format): Promise<Blob> {
  const key = `${format}|${url}`;
  const ready = cache.get(key);
  if (ready) return ready;
  const pending = convert(url, format);
  cache.set(key, pending);
  // Una falla no se guarda: el próximo toque vuelve a intentar.
  pending.catch(() => cache.delete(key));
  while (cache.size > CACHE_SIZE) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  return pending;
}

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

/** ¿El navegador puede pasarle un archivo a otra app (hoja de compartir)? */
export function canShareFiles(): boolean {
  if (
    typeof navigator === "undefined" ||
    typeof navigator.share !== "function" ||
    typeof navigator.canShare !== "function"
  ) {
    return false;
  }
  try {
    return navigator.canShare({
      files: [new File([""], "foto.jpg", { type: "image/jpeg" })],
    });
  } catch {
    return false;
  }
}

/** ¿Se puede copiar una imagen al portapapeles? */
export function canCopyImages(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.clipboard?.write === "function" &&
    typeof ClipboardItem !== "undefined"
  );
}

/**
 * - "shared": se abrió la hoja y se mandó.
 * - "cancelled": la persona cerró la hoja sin mandar.
 * - "retry": la foto tardó en bajar y el navegador ya no tomó el toque; quedó
 *   lista, así que el segundo toque sale al instante.
 * - "unsupported": este navegador no comparte archivos.
 * - "failed": no se pudo bajar o convertir la foto.
 */
export type ShareOutcome =
  | "shared"
  | "cancelled"
  | "retry"
  | "unsupported"
  | "failed";

/** Nombre de archivo prolijo ("llavero-apl.jpg") a partir de un texto. */
export function photoFileName(base: string, extension: string): string {
  const slug = base
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "foto"}.${extension}`;
}

/** Abre la hoja de compartir del teléfono con la foto y, si hay, el texto. */
export async function shareImageFile(opts: {
  url: string;
  /** Nombre del archivo sin extensión (el slug del producto, "consulta"). */
  name: string;
  /** Comentario que acompaña a la foto. */
  text?: string;
}): Promise<ShareOutcome> {
  if (!canShareFiles()) return "unsupported";
  let file: File;
  try {
    const blob = await prepareImage(opts.url, "jpeg");
    file = new File([blob], photoFileName(opts.name, "jpg"), {
      type: "image/jpeg",
    });
  } catch {
    return "failed";
  }
  const withText: ShareData = { files: [file], text: opts.text };
  // Algún navegador acepta el archivo pero no archivo + texto: va la foto sola.
  const data: ShareData =
    opts.text && navigator.canShare(withText) ? withText : { files: [file] };
  try {
    await navigator.share(data);
    return "shared";
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    if (name === "AbortError") return "cancelled";
    if (name === "NotAllowedError") return "retry";
    return "failed";
  }
}

/** Copia la foto al portapapeles para pegarla en un chat (Ctrl+V). */
export async function copyImageToClipboard(url: string): Promise<boolean> {
  if (!canCopyImages()) return false;
  const png = prepareImage(url, "png");
  try {
    // Con la promesa adentro, el navegador toma el clic aunque la foto tarde.
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    return true;
  } catch {
    // Navegadores que no aceptan una promesa: se espera la foto y se copia.
    try {
      const blob = await png;
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
      return true;
    } catch {
      return false;
    }
  }
}
