"use client";

import { useEffect, useState } from "react";
import { toast } from "@/stores/toastStore";
import {
  enablePush,
  getPushState,
  needsHomeScreenForPush,
  onPushChange,
} from "../push-client";
import {
  PUSH_INVITE_KEY,
  inviteSnoozed,
  pushInviteKind,
  type PushInviteKind,
} from "../push-invite";

const BellIcon = (
  <svg
    viewBox="0 0 24 24"
    width={22}
    height={22}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.7 21a2 2 0 0 1-3.4 0" />
  </svg>
);

/**
 * Cartel arriba del panel que invita a activar los avisos en este dispositivo
 * (pedido de Ale, 2026-12-06). Es opcional: "Ahora no" lo esconde 7 días en
 * este navegador; si se activan (acá o desde la campana) no vuelve a salir.
 * En iPhone/iPad sin instalar explica cómo agregar el panel a la pantalla de
 * inicio, que es la única forma de recibir avisos ahí.
 */
export function PushInvite() {
  const [kind, setKind] = useState<PushInviteKind>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let snoozed = false;
    try {
      snoozed = inviteSnoozed(
        localStorage.getItem(PUSH_INVITE_KEY),
        Date.now(),
      );
    } catch {
      // sin acceso al almacenamiento: se muestra igual
    }
    if (snoozed) return;
    let active = true;
    void getPushState().then((state) => {
      if (active) setKind(pushInviteKind(state, needsHomeScreenForPush()));
    });
    // Activados o bloqueados desde la campana: el cartel se va.
    const stop = onPushChange((state) => {
      if (state !== "off") setKind(null);
    });
    return () => {
      active = false;
      stop();
    };
  }, []);

  function snooze() {
    try {
      localStorage.setItem(PUSH_INVITE_KEY, new Date().toISOString());
    } catch {
      // sin almacenamiento: se esconde hasta la próxima carga
    }
    setKind(null);
  }

  async function activate() {
    setBusy(true);
    try {
      // Directo desde el toque: el iPhone solo pide permiso si viene de uno.
      const next = await enablePush();
      if (next === "on") {
        toast(
          "Listo: los avisos te van a llegar a este dispositivo.",
          "success",
        );
        setKind(null);
      } else if (next === "denied") {
        toast(
          "El navegador bloqueó los avisos. Para habilitarlos: candado de la barra de direcciones → Notificaciones → Permitir.",
        );
        setKind(null);
      } else if (next === "off") {
        toast("No se activaron. Cuando quieras, tocá «Activar avisos».");
      } else {
        setKind(null);
      }
    } catch {
      toast(
        "No se pudieron activar los avisos (el navegador no respondió). Probá de nuevo en un rato.",
        "danger",
      );
    } finally {
      setBusy(false);
    }
  }

  if (!kind) return null;

  const ipad =
    typeof navigator !== "undefined" &&
    !/iPhone|iPod/.test(navigator.userAgent);

  return (
    <section
      aria-label="Avisos en este dispositivo"
      className="mb-5 flex flex-col gap-3 rounded-lg border p-3.5 sm:flex-row sm:items-center sm:gap-4"
      style={{
        background: "rgba(var(--gold-rgb), 0.08)",
        borderColor: "rgba(var(--gold-rgb), 0.35)",
      }}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span
          className="mt-0.5 shrink-0"
          style={{ color: "var(--gold-bright)" }}
        >
          {BellIcon}
        </span>
        {kind === "activate" ? (
          <div className="min-w-0">
            <p className="text-fg text-[14px] font-semibold">
              ¿Querés recibir avisos en este dispositivo?
            </p>
            <p className="text-dim mt-0.5 text-[12.5px] leading-snug">
              Te llega una notificación al celular o a la compu cuando entra una
              consulta, un pedido o un mensaje, aunque tengas el panel cerrado.
              Qué avisos recibir lo elegís en la campana → Configurar.
            </p>
          </div>
        ) : (
          <div className="min-w-0">
            <p className="text-fg text-[14px] font-semibold">
              Avisos en el {ipad ? "iPad" : "iPhone"}
            </p>
            <p className="text-dim mt-0.5 text-[12.5px] leading-snug">
              Para que te lleguen, agregá el panel a la pantalla de inicio: tocá
              Compartir (el cuadrado con la flecha) → «Agregar a inicio» y entrá
              desde ese ícono. La primera vez te pide iniciar sesión de nuevo;
              ahí te aparece este mismo cartel para activarlos.
            </p>
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
        {kind === "activate" ? (
          <>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={() => void activate()}
            >
              {busy ? "Activando…" : "Activar avisos"}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={snooze}
            >
              Ahora no
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={snooze}
          >
            Entendido
          </button>
        )}
      </div>
    </section>
  );
}
