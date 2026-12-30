"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useMounted } from "@/hooks/use-mounted";
import { ANIO_NUEVO, esAnioNuevo, primerNombre } from "./anio-nuevo";

const keyFor = (userId: string) =>
  `hefesto:anio-nuevo:${ANIO_NUEVO.year}:${userId}`;

/** Chispas doradas que suben: posiciones fijas, así no cambian al redibujar. */
const SPARKS = Array.from({ length: 28 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  size: 3 + ((i * 7) % 5),
  delay: ((i * 13) % 50) / 10,
  duration: 5 + ((i * 11) % 40) / 10,
}));

/**
 * Pantalla de "Feliz Año Nuevo" para el equipo: se abre sola al entrar al
 * panel el 1 de enero y no vuelve a salir (una vez por persona y dispositivo).
 */
export function AnioNuevoSaludo({
  userId,
  name,
}: {
  userId: string;
  name: string;
}) {
  const mounted = useMounted();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!esAnioNuevo()) return;
    try {
      if (localStorage.getItem(keyFor(userId))) return;
      // Se marca al abrir: si cierran la pestaña en el medio, no se repite.
      localStorage.setItem(keyFor(userId), "1");
    } catch {
      return; // sin dónde recordarlo, mejor no mostrarla cada vez
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- depende de la fecha y del navegador
    setOpen(true);
  }, [userId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!mounted || !open) return null;
  const first = primerNombre(name);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="anio-nuevo-titulo"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        display: "grid",
        placeItems: "center",
        padding: 24,
        overflow: "hidden",
        background:
          "radial-gradient(120% 90% at 50% 0%, #2a1c06 0%, #0b0b10 55%, #050507 100%)",
        animation: "anFade .6s ease both",
      }}
    >
      <style>{`
        @keyframes anFade { from { opacity: 0 } to { opacity: 1 } }
        @keyframes anRise {
          0% { transform: translateY(0) scale(.6); opacity: 0 }
          15% { opacity: 1 }
          100% { transform: translateY(-110vh) scale(1.1); opacity: 0 }
        }
        @keyframes anPop {
          from { transform: translateY(18px) scale(.96); opacity: 0 }
          to { transform: none; opacity: 1 }
        }
        @keyframes anGlow {
          0%, 100% { text-shadow: 0 0 24px rgba(255,196,84,.35) }
          50% { text-shadow: 0 0 46px rgba(255,196,84,.75) }
        }
        @media (prefers-reduced-motion: reduce) {
          .an-spark { display: none }
          .an-card, .an-year { animation: none !important }
        }
      `}</style>
      {SPARKS.map((s, i) => (
        <span
          key={i}
          aria-hidden
          className="an-spark"
          style={{
            position: "absolute",
            bottom: -12,
            left: `${s.left}%`,
            width: s.size,
            height: s.size,
            borderRadius: "50%",
            background: i % 3 === 0 ? "#fff4d6" : "#ffc454",
            boxShadow: "0 0 10px 2px rgba(255,196,84,.6)",
            animation: `anRise ${s.duration}s linear ${s.delay}s infinite`,
          }}
        />
      ))}
      <div
        className="an-card"
        style={{
          position: "relative",
          maxWidth: 520,
          width: "100%",
          textAlign: "center",
          color: "#f6f1e7",
          animation: "anPop .7s cubic-bezier(.2,.8,.2,1) .15s both",
        }}
      >
        <div
          className="an-year font-display"
          aria-hidden
          style={{
            fontSize: "clamp(64px, 18vw, 128px)",
            fontWeight: 800,
            lineHeight: 1,
            letterSpacing: 2,
            color: "#ffc454",
            animation: "anGlow 3.2s ease-in-out infinite",
          }}
        >
          {ANIO_NUEVO.year}
        </div>
        <h2
          id="anio-nuevo-titulo"
          style={{
            margin: "18px 0 0",
            fontSize: "clamp(24px, 6vw, 34px)",
            fontWeight: 700,
          }}
        >
          ¡Feliz Año Nuevo{first ? `, ${first}` : ""}!
        </h2>
        {ANIO_NUEVO.lines.map((line) => (
          <p
            key={line}
            style={{
              margin: "16px auto 0",
              maxWidth: 440,
              fontSize: 16,
              lineHeight: 1.6,
              color: "rgba(246,241,231,.86)",
            }}
          >
            {line}
          </p>
        ))}
        <p
          style={{
            margin: "22px 0 0",
            fontSize: 18,
            fontWeight: 600,
            color: "#ffc454",
          }}
        >
          — {ANIO_NUEVO.sign}
        </p>
        <button
          type="button"
          autoFocus
          onClick={() => setOpen(false)}
          style={{
            marginTop: 30,
            padding: "12px 28px",
            borderRadius: 999,
            border: 0,
            cursor: "pointer",
            fontSize: 15,
            fontWeight: 700,
            color: "#1a1204",
            background: "linear-gradient(135deg, #ffd27a, #ffb02e)",
          }}
        >
          ¡Feliz año!
        </button>
      </div>
    </div>,
    document.body,
  );
}
