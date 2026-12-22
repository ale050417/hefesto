/**
 * Reenviar un VIDEO del chat como video de verdad (pedido de Ale, 2026-12-21:
 * "que los videos que manda Agus se puedan reenviar a un chat de WhatsApp").
 *  - En el celular, por la hoja de compartir del teléfono: se elige WhatsApp.
 *  - En la compu (o si el navegador no comparte ese formato) se descarga: el
 *    portapapeles no admite videos, así que se arrastra al chat.
 *
 * El video se baja directo del almacenamiento, no pasa por Vercel. Solo corre
 * en el navegador.
 */
import type { ShareOutcome } from "./share-image";

const MIME: Record<string, string> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  "3gp": "video/3gpp",
};

/** Nombre y tipo del archivo, según la extensión de la dirección. */
export function videoFileInfo(
  url: string,
  name: string,
): { name: string; type: string } {
  const path = url.split(/[?#]/)[0]!;
  const found = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase();
  const ext = found && MIME[found] ? found : "mp4";
  return { name: `${name}.${ext}`, type: MIME[ext]! };
}

/** ¿Este navegador puede pasarle este tipo de video a otra app? */
export function canShareVideo(url: string): boolean {
  if (
    typeof navigator === "undefined" ||
    typeof navigator.share !== "function" ||
    typeof navigator.canShare !== "function"
  ) {
    return false;
  }
  try {
    const info = videoFileInfo(url, "video");
    return navigator.canShare({
      files: [new File([""], info.name, { type: info.type })],
    });
  } catch {
    return false;
  }
}

// Solo el último: pesan hasta 50 MB. Sirve para el segundo toque ("retry").
let last: { url: string; blob: Promise<Blob> } | null = null;

function fetchVideo(url: string): Promise<Blob> {
  if (last?.url === url) return last.blob;
  const blob = fetch(url, { mode: "cors" }).then((res) => {
    if (!res.ok) throw new Error(`No se pudo bajar el video (${res.status})`);
    return res.blob();
  });
  const entry = { url, blob };
  last = entry;
  // Una falla no se guarda: el próximo toque vuelve a intentar.
  blob.catch(() => {
    if (last === entry) last = null;
  });
  return blob;
}

async function videoFile(url: string, name: string): Promise<File> {
  const info = videoFileInfo(url, name);
  return new File([await fetchVideo(url)], info.name, { type: info.type });
}

/** Abre la hoja de compartir del teléfono con el video. */
export async function shareVideoFile(
  url: string,
  name: string,
): Promise<ShareOutcome> {
  if (!canShareVideo(url)) return "unsupported";
  let file: File;
  try {
    file = await videoFile(url, name);
  } catch {
    return "failed";
  }
  try {
    await navigator.share({ files: [file] });
    return "shared";
  } catch (error) {
    const kind = (error as { name?: string } | null)?.name;
    if (kind === "AbortError") return "cancelled";
    // Tardó en bajar y el navegador ya no tomó el toque: el próximo sale ya.
    if (kind === "NotAllowedError") return "retry";
    return "failed";
  }
}

/** Descarga el video en la compu. */
export async function downloadVideo(
  url: string,
  name: string,
): Promise<boolean> {
  try {
    const file = await videoFile(url, name);
    const href = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = href;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
    return true;
  } catch {
    return false;
  }
}
