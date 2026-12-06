"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { WhatsappIcon } from "@/components/shared/whatsapp-icon";
import { siteUrl } from "@/lib/site";
import {
  canCopyImages,
  canShareFiles,
  copyImageToClipboard,
  isAppleMobile,
  isTouchDevice,
  prepareImage,
  shareImageFile,
} from "@/lib/share-image";
import { toast } from "@/stores/toastStore";
import { productShareLink, productShareText, whatsappShareUrl } from "../share";

type Props = {
  name: string;
  slug: string;
  /** Precio ya formateado; va en el mensaje. */
  price?: string | null;
  /** Foto que se manda (la portada). Sin foto va solo el texto con el link. */
  image?: string | null;
};

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Margen para abrir WhatsApp después de un clic: los navegadores dejan abrir
 * una pestaña hasta unos 5 s después; se usa menos para no quedar al límite.
 */
const CLICK_BUDGET_MS = 3500;

/** Abre WhatsApp en otra pestaña. false si el navegador la frenó. */
function openWhatsapp(href: string): boolean {
  const win = window.open(href, "_blank");
  if (!win) return false;
  win.opener = null;
  return true;
}

/**
 * "Compartir" manda la FOTO, no solo el link (pedido de Ale, 2026-12-06):
 *  - En el celular: la hoja de compartir del teléfono, con la foto y el texto
 *    (nombre, precio y link) de comentario.
 *  - En la compu, solo en el panel (`desktopCopy`): copia la foto y abre
 *    WhatsApp con el texto; la foto se pega en el chat con Ctrl+V.
 * Sin foto, o si el navegador no puede, el link hace lo de siempre (texto).
 */
function useWhatsappShare({
  image,
  slug,
  text,
  href,
  desktopCopy,
}: {
  image: string | null | undefined;
  slug: string;
  text: string;
  href: string;
  desktopCopy: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const hoverTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (hoverTimer.current != null) window.clearTimeout(hoverTimer.current);
    },
    [],
  );

  /** Cómo sale la foto en ESTE dispositivo (se decide al tocar, no antes). */
  function mode(): "sheet" | "copy" | "link" {
    if (!image) return "link";
    if (isTouchDevice() && canShareFiles()) return "sheet";
    if (!isTouchDevice() && desktopCopy && canCopyImages()) return "copy";
    return "link";
  }

  /** Al apoyar el dedo o el mouse la foto ya se empieza a preparar. */
  function warmUp() {
    if (!image) return;
    const how = mode();
    if (how === "link") return;
    void prepareImage(image, how === "sheet" ? "jpeg" : "png").catch(
      () => undefined,
    );
  }

  /**
   * Con el mouse arriba del botón un instante (no al pasar de largo) la foto
   * se prepara antes del clic: así WhatsApp abre enseguida.
   */
  function hoverStart() {
    hoverEnd();
    hoverTimer.current = window.setTimeout(warmUp, 120);
  }
  function hoverEnd() {
    if (hoverTimer.current == null) return;
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
  }

  async function onClick(e: MouseEvent<HTMLAnchorElement>) {
    // Ctrl/⌘ + clic, botón del medio…: el link de siempre.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    const how = mode();
    if (how === "link" || !image) return;
    e.preventDefault();
    if (busy) return;
    const startedAt = performance.now();
    setBusy(true);
    try {
      if (how === "sheet") {
        // En iPhone, WhatsApp se queda con la foto y descarta el texto: queda
        // copiado para pegarlo como comentario.
        const apple = isAppleMobile();
        if (apple) void copyText(text);
        const outcome = await shareImageFile({ url: image, name: slug, text });
        if (outcome === "shared") {
          if (apple)
            toast("Si la foto salió sin texto, pegalo: quedó copiado.");
        } else if (outcome === "retry") {
          toast("Foto lista: tocá de nuevo para enviarla.");
        } else if (outcome !== "cancelled" && !openWhatsapp(href)) {
          // No hubo foto y el teléfono frenó la pestaña: WhatsApp abre acá.
          window.location.href = href;
        }
        return;
      }
      const copied = await copyImageToClipboard(image);
      if (copied) {
        toast(
          "Foto copiada: en el chat de WhatsApp pegala con Ctrl+V.",
          "success",
        );
        // Un momento para leer el aviso antes de que WhatsApp tape el panel,
        // sin pasarse del margen que el navegador da después de un clic.
        const left = CLICK_BUDGET_MS - (performance.now() - startedAt);
        if (left > 0) {
          await new Promise((ok) => setTimeout(ok, Math.min(1200, left)));
        }
      }
      // Si la foto tardó demasiado, el navegador ya no deja abrir una pestaña
      // por este clic. No se saca a la persona del panel: toca de nuevo y,
      // con la foto ya lista, sale al instante.
      const stillAllowed = navigator.userActivation?.isActive ?? true;
      if (!stillAllowed || !openWhatsapp(href)) {
        toast(
          copied
            ? "La foto ya está copiada: tocá de nuevo para abrir WhatsApp."
            : "Tocá de nuevo para abrir WhatsApp.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return { onClick, warmUp, hoverStart, hoverEnd, busy };
}

const LinkIcon = (
  <svg
    viewBox="0 0 24 24"
    width={15}
    height={15}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5" />
    <path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" />
  </svg>
);

/**
 * Compartir un producto (pedido de Antonella, 2026-11-18): WhatsApp con el
 * nombre, el precio y el link ya escritos, y "Copiar link" para pegarlo donde
 * haga falta. Es la fila que va en la página del producto de la tienda. En el
 * celular, WhatsApp manda además la FOTO (2026-12-06).
 */
export function ShareProduct({ name, slug, price, image }: Props) {
  const [copied, setCopied] = useState(false);
  const link = productShareLink(siteUrl, slug);
  const text = productShareText({ name, link, price });
  const href = whatsappShareUrl(text);
  const share = useWhatsappShare({
    image,
    slug,
    text,
    href,
    desktopCopy: false,
  });

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      <span className="text-faint">Compartir:</span>
      <a
        href={href}
        target="_blank"
        rel="noreferrer noopener"
        className="text-dim hover:text-fg inline-flex items-center gap-1.5 transition-colors"
        style={share.busy ? { opacity: 0.6 } : undefined}
        aria-busy={share.busy}
        onPointerEnter={share.hoverStart}
        onPointerLeave={share.hoverEnd}
        onPointerDown={share.warmUp}
        onClick={share.onClick}
      >
        <WhatsappIcon size={16} />
        {share.busy ? "Preparando la foto…" : "WhatsApp"}
      </a>
      <button
        type="button"
        className="text-dim hover:text-fg inline-flex items-center gap-1.5 transition-colors"
        onClick={async () => {
          if (!(await copyText(link))) return;
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2000);
        }}
      >
        {LinkIcon}
        <span aria-live="polite">
          {copied ? "Link copiado" : "Copiar link"}
        </span>
      </button>
    </div>
  );
}

/** El mismo WhatsApp, como botón de ícono para las listas del panel. */
export function ShareProductIcon({
  name,
  slug,
  price,
  image,
  className,
  style,
}: Props & { className?: string; style?: React.CSSProperties }) {
  const link = productShareLink(siteUrl, slug);
  const text = productShareText({ name, link, price });
  const href = whatsappShareUrl(text);
  const share = useWhatsappShare({
    image,
    slug,
    text,
    href,
    desktopCopy: true,
  });
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className={className}
      style={share.busy ? { ...style, opacity: 0.55 } : style}
      title={
        image
          ? "Compartir por WhatsApp con la foto (en la compu queda copiada: pegala en el chat con Ctrl+V)"
          : "Compartir por WhatsApp"
      }
      aria-label={`Compartir ${name} por WhatsApp`}
      aria-busy={share.busy}
      onPointerEnter={share.hoverStart}
      onPointerLeave={share.hoverEnd}
      onPointerDown={share.warmUp}
      onClick={(e) => {
        e.stopPropagation();
        void share.onClick(e);
      }}
    >
      <WhatsappIcon size={15} />
    </a>
  );
}
