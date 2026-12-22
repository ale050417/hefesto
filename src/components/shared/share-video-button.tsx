"use client";

import { useState } from "react";
import { useMounted } from "@/hooks/use-mounted";
import { isTouchDevice } from "@/lib/device";
import {
  canShareVideo,
  downloadVideo,
  shareVideoFile,
} from "@/lib/share-video";
import { cn } from "@/lib/utils";
import { toast } from "@/stores/toastStore";

/**
 * Reenvía un video del chat a WhatsApp como video, no como link (pedido de
 * Ale, 2026-12-21). En el celular abre la hoja de compartir; en la compu lo
 * descarga para arrastrarlo al chat.
 */
export function ShareVideoButton({
  url,
  name = "hefesto-3d",
  className,
}: {
  url: string;
  /** Nombre del archivo que recibe la otra persona, sin extensión. */
  name?: string;
  className?: string;
}) {
  const mounted = useMounted();
  const [busy, setBusy] = useState(false);
  // Se decide en el navegador (en el servidor no hay con qué saberlo).
  if (!mounted) return null;
  const sheet = isTouchDevice() && canShareVideo(url);

  async function send() {
    if (busy) return;
    setBusy(true);
    try {
      if (sheet) {
        const outcome = await shareVideoFile(url, name);
        if (outcome === "retry") {
          toast("Video listo: tocá de nuevo para enviarlo.");
        } else if (outcome === "failed" || outcome === "unsupported") {
          toast("No se pudo compartir el video.", "danger");
        }
        return;
      }
      if (await downloadVideo(url, name)) {
        toast("Video descargado: arrastralo al chat de WhatsApp.", "success");
      } else {
        toast("No se pudo descargar el video.", "danger");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      className={cn("btn btn-secondary btn-sm", className)}
      disabled={busy}
      onClick={() => void send()}
    >
      {busy
        ? "Preparando el video…"
        : sheet
          ? "Reenviar video"
          : "Descargar video"}
    </button>
  );
}
