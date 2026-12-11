"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Grabar un audio con el micrófono del dispositivo (chat de la consulta,
 * sugerencia de Agustín 2026-12-10). Graba liviano (voz) y se corta solo a los
 * 3 minutos, así nunca pasa el tope de subida.
 */

/**
 * Tope de la grabación, en segundos. Chrome graba el MP4 a ~100-130 kbps
 * aunque se le pida menos: 3 minutos son ~3 MB, dentro de los 4 MB de subida.
 */
export const MAX_AUDIO_SECONDS = 180;
const BITS_PER_SECOND = 32_000;

/**
 * Formatos que se prueban, en orden. Primero MP4/AAC: es el único que suena
 * en todos lados (la app de iPhone no reproduce WebM). Chrome y Safari lo
 * graban; Firefox cae en WebM/Ogg.
 */
const MIME_CANDIDATES = [
  "audio/mp4;codecs=mp4a.40.2",
  "audio/mp4",
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
];

export type RecordedAudio = { blob: Blob; url: string; seconds: number };

/** Por qué no se pudo grabar, en palabras para la persona. */
export function recorderErrorMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "El navegador no tiene permiso para usar el micrófono. Permitilo desde el candado de la barra de direcciones y probá de nuevo.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "No se encontró ningún micrófono en este dispositivo.";
  }
  if (name === "NotReadableError") {
    return "Otra aplicación está usando el micrófono. Cerrala y probá de nuevo.";
  }
  return "No se pudo grabar el audio en este navegador.";
}

/** "1:05" */
export function formatSeconds(total: number): string {
  const s = Math.max(0, Math.floor(total));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function canRecordAudio(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof MediaRecorder !== "undefined" &&
    !!navigator.mediaDevices?.getUserMedia
  );
}

export function useAudioRecorder(onError: (message: string) => void) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [audio, setAudio] = useState<RecordedAudio | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedAt = useRef(0);
  // Al cancelar, lo grabado se tira en vez de quedar listo para enviar.
  const discard = useRef(false);

  const release = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    recorder.current = null;
  }, []);

  const stop = useCallback(() => {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }, []);

  const start = useCallback(async () => {
    if (recorder.current) return;
    if (!canRecordAudio()) {
      onError("Este navegador no puede grabar audios.");
      return;
    }
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = media;
      const mimeType = MIME_CANDIDATES.find((m) =>
        MediaRecorder.isTypeSupported(m),
      );
      const rec = new MediaRecorder(media, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: BITS_PER_SECOND,
      });
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.onstop = () => {
        const length = Math.max(
          1,
          Math.round((Date.now() - startedAt.current) / 1000),
        );
        const type = rec.mimeType || mimeType || "audio/webm";
        release();
        setRecording(false);
        if (discard.current || chunks.length === 0) return;
        const blob = new Blob(chunks, { type });
        setAudio({ blob, url: URL.createObjectURL(blob), seconds: length });
      };
      rec.onerror = () => {
        discard.current = true;
        release();
        setRecording(false);
        onError("La grabación se cortó. Probá de nuevo.");
      };
      recorder.current = rec;
      discard.current = false;
      startedAt.current = Date.now();
      setSeconds(0);
      setRecording(true);
      rec.start();
      timer.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt.current) / 1000);
        setSeconds(elapsed);
        if (elapsed >= MAX_AUDIO_SECONDS) stop();
      }, 250);
    } catch (error) {
      release();
      setRecording(false);
      onError(recorderErrorMessage(error));
    }
  }, [onError, release, stop]);

  /** Corta la grabación en curso y la tira. */
  const cancel = useCallback(() => {
    discard.current = true;
    stop();
  }, [stop]);

  /** Saca el audio ya grabado (se envió o se descartó). */
  const clear = useCallback(() => {
    setAudio((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
  }, []);

  // Al cerrar el chat: soltar el micrófono.
  useEffect(
    () => () => {
      discard.current = true;
      if (recorder.current?.state === "recording") recorder.current.stop();
      release();
    },
    [release],
  );

  return { recording, seconds, audio, start, stop, cancel, clear };
}
