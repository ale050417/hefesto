"use client";

import { useState } from "react";
import { useMounted } from "@/hooks/use-mounted";
import {
  canCopyImages,
  canShareFiles,
  copyImageToClipboard,
  isTouchDevice,
  prepareImage,
  shareImageFile,
} from "@/lib/share-image";
import { cn } from "@/lib/utils";
import { toast } from "@/stores/toastStore";

/**
 * Manda una foto como IMAGEN, no como link (pedido de Ale, 2026-12-06): para
 * pasarle al cliente la foto de una consulta o del chat.
 *  - En el celular abre la hoja de compartir del teléfono (WhatsApp, etc.).
 *  - En la compu la copia: se pega en el chat con Ctrl+V.
 * Si el navegador no puede ninguna de las dos, el botón no se dibuja.
 */
export function SharePhotoButton({
  url,
  name = "foto",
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
  const how = !mounted
    ? null
    : isTouchDevice() && canShareFiles()
      ? "sheet"
      : canCopyImages()
        ? "copy"
        : null;
  if (!how) return null;

  async function send() {
    if (busy) return;
    setBusy(true);
    try {
      if (how === "sheet") {
        const outcome = await shareImageFile({ url, name });
        if (outcome === "retry") {
          toast("Foto lista: tocá de nuevo para enviarla.");
        } else if (outcome === "failed" || outcome === "unsupported") {
          toast("No se pudo compartir la foto.", "danger");
        }
        return;
      }
      if (await copyImageToClipboard(url)) {
        toast("Foto copiada: pegala en el chat con Ctrl+V.", "success");
      } else {
        toast("No se pudo copiar la foto.", "danger");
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
      // Al apoyar el dedo o el mouse la foto ya se empieza a preparar.
      onPointerDown={() =>
        void prepareImage(url, how === "sheet" ? "jpeg" : "png").catch(
          () => undefined,
        )
      }
      onClick={() => void send()}
    >
      {busy
        ? "Preparando la foto…"
        : how === "sheet"
          ? "Compartir foto"
          : "Copiar foto"}
    </button>
  );
}
