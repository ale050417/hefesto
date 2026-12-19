"use client";

import { useEffect, useRef } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/core/supabase/browser";
import { PING_EVENT } from "@/core/realtime/topics";

/**
 * Escucha un canal de avisos en vivo (ver `core/realtime/topics.ts`) y llama a
 * `onPing` cuando el servidor avisa que algo cambió. Reemplaza a "preguntar
 * cada pocos segundos" (2026-12-18: eso era lo que más gastaba en Vercel).
 *
 * - Con el aviso andando, `onPing` corre solo cuando hay novedades, más una
 *   vez cada `safetyMs` por si algún aviso se perdió.
 * - Si el canal no conecta (Realtime caído o bloqueado), se vuelve a preguntar
 *   cada `fallbackMs`: más lento que antes, pero nunca se queda congelado.
 * - Con la pestaña oculta no se hace nada; al volver se pone al día si llegó
 *   algo mientras tanto (o si pasó mucho tiempo).
 * - Varias pantallas pueden escuchar el mismo canal: se comparte UNA conexión.
 */
export function useRealtimePing(
  topic: string | null,
  onPing: () => void,
  {
    fallbackMs,
    safetyMs = 5 * 60_000,
  }: { fallbackMs: number; safetyMs?: number },
): void {
  const callback = useRef(onPing);
  useEffect(() => {
    callback.current = onPing;
  });

  useEffect(() => {
    if (!topic) return;
    let live = false;
    let pending = false;
    let lastRun = Date.now();
    let burst: ReturnType<typeof setTimeout> | null = null;

    const run = () => {
      if (document.hidden) {
        pending = true;
        return;
      }
      pending = false;
      lastRun = Date.now();
      callback.current();
    };
    // Varios avisos seguidos (un mensaje avisa al chat y a la lista) = una vez.
    const onAviso = () => {
      if (burst) return;
      burst = setTimeout(() => {
        burst = null;
        run();
      }, 300);
    };

    const leave = joinTopic(topic, onAviso, (ok) => {
      live = ok;
    });

    const timer = setInterval(
      () => {
        if (document.hidden) return;
        const wait = live ? safetyMs : fallbackMs;
        if (Date.now() - lastRun >= wait) run();
      },
      Math.min(fallbackMs, 15_000),
    );

    const onVisible = () => {
      if (document.hidden) return;
      const stale = Date.now() - lastRun >= (live ? safetyMs : fallbackMs);
      if (pending || stale) run();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      leave();
      clearInterval(timer);
      if (burst) clearTimeout(burst);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [topic, fallbackMs, safetyMs]);
}

// --- Una conexión por canal, compartida entre las pantallas que lo escuchan ---

type Shared = {
  channel: RealtimeChannel;
  listeners: Set<() => void>;
  watchers: Set<(live: boolean) => void>;
  live: boolean;
  /** Cierre demorado: si alguien vuelve a escuchar enseguida, se reusa. */
  closing: ReturnType<typeof setTimeout> | null;
};

/** Cuánto espera un canal sin oyentes antes de cerrarse. */
const CLOSE_AFTER_MS = 10_000;

const shared = new Map<string, Shared>();

function openTopic(topic: string): Shared | null {
  const created: Shared = {
    channel: createClient().channel(topic),
    listeners: new Set(),
    watchers: new Set(),
    live: false,
    closing: null,
  };
  try {
    created.channel
      .on("broadcast", { event: PING_EVENT }, () => {
        for (const listener of created.listeners) listener();
      })
      .subscribe((status) => {
        created.live = status === "SUBSCRIBED";
        for (const watcher of created.watchers) watcher(created.live);
      });
  } catch (e) {
    // Supabase devuelve el canal viejo si todavía se está cerrando uno con el
    // mismo nombre, y ese no se puede volver a suscribir. Por ahora sin aviso
    // en vivo: la pantalla pregunta sola (respaldo) y la próxima vez conecta.
    console.warn("[realtime] canal ocupado, uso el respaldo:", topic, e);
    return null;
  }
  return created;
}

function joinTopic(
  topic: string,
  onAviso: () => void,
  onLive: (live: boolean) => void,
): () => void {
  let entry = shared.get(topic);
  if (entry?.closing) {
    clearTimeout(entry.closing);
    entry.closing = null;
  }
  if (!entry) {
    const opened = openTopic(topic);
    if (!opened) {
      onLive(false);
      return () => {};
    }
    shared.set(topic, opened);
    entry = opened;
  }
  const current = entry;
  current.listeners.add(onAviso);
  current.watchers.add(onLive);
  onLive(current.live);
  return () => {
    current.listeners.delete(onAviso);
    current.watchers.delete(onLive);
    if (current.listeners.size > 0 || current.closing) return;
    current.closing = setTimeout(() => {
      current.closing = null;
      if (current.listeners.size > 0) return;
      shared.delete(topic);
      void createClient().removeChannel(current.channel);
    }, CLOSE_AFTER_MS);
  };
}
