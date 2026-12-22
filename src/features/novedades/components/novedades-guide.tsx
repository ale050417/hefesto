"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePerms } from "@/components/auth/perms-provider";
import { Modal } from "@/components/ui/modal";
import { useMounted } from "@/hooks/use-mounted";
import { RELEASES, pendingSteps } from "../releases";

const OPEN_EVENT = "hefesto:novedades";
const keyFor = (userId: string) => `hefesto:novedades:${userId}`;

/** Vuelve a abrir la última guía (pie del menú lateral). */
export function openNovedades() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

function readSeen(userId: string): string | null {
  try {
    return localStorage.getItem(keyFor(userId));
  } catch {
    // Sin almacenamiento no se podría recordar: mejor no abrirla cada vez.
    return RELEASES[0]?.id ?? null;
  }
}

/**
 * Guía paso a paso de lo último que se agregó al panel. Se abre sola la primera
 * vez que cada persona entra después de una novedad (ver `releases.ts`).
 */
export function NovedadesGuide({ userId }: { userId: string }) {
  const mounted = useMounted();
  const perms = usePerms();
  const [closed, setClosed] = useState(false);
  const [again, setAgain] = useState(false);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const onOpen = () => {
      setIndex(0);
      setAgain(true);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  if (!mounted || (closed && !again)) return null;
  const steps = pendingSteps(
    RELEASES,
    again ? null : readSeen(userId),
    (module, action) =>
      perms[module]?.[action as "ver" | "crear" | "editar" | "eliminar"] ??
      false,
  );
  const step = steps[index];
  if (!step) return null;
  const last = index === steps.length - 1;

  function close() {
    try {
      localStorage.setItem(keyFor(userId), RELEASES[0]!.id);
    } catch {
      // sin almacenamiento: queda cerrada hasta la próxima carga
    }
    setClosed(true);
    setAgain(false);
  }

  return (
    <Modal
      open
      onClose={close}
      title="Qué hay de nuevo"
      footer={
        <>
          {index > 0 ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setIndex(index - 1)}
            >
              Anterior
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => (last ? close() : setIndex(index + 1))}
          >
            {last ? "Entendido" : "Siguiente"}
          </button>
        </>
      }
    >
      <div aria-live="polite">
        <p className="text-faint text-xs">
          {index + 1} de {steps.length}
        </p>
        <h4 className="text-fg mt-1 text-base font-semibold">{step.title}</h4>
        <p className="text-dim mt-2 text-sm leading-relaxed">{step.body}</p>
        {step.href ? (
          <Link
            href={step.href}
            className="text-primary mt-3 inline-block text-sm hover:underline"
            onClick={close}
          >
            Ir a verlo
          </Link>
        ) : null}
      </div>
    </Modal>
  );
}
