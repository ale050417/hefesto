"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { consultaTopic } from "@/core/realtime/topics";
import { ShareVideoButton } from "@/components/shared/share-video-button";
import { useRealtimePing } from "@/hooks/use-realtime-ping";
import { compressImageToWebp } from "@/lib/image-compress";
import { cn } from "@/lib/utils";
import { toast } from "@/stores/toastStore";
import {
  getInquiryChatAction,
  prepareChatVideoUploadAction,
  sendInquiryMessageAction,
} from "../actions";
import type { ChatMessageView } from "../chat";
import {
  MAX_CHAT_BODY,
  MAX_CHAT_VIDEO_BYTES,
  MAX_CHAT_VIDEO_SECONDS,
  chatAudioExt,
  chatVideoExt,
} from "../schemas";
import {
  MAX_AUDIO_SECONDS,
  formatSeconds,
  useAudioRecorder,
} from "./use-audio-recorder";

/**
 * Los mensajes nuevos llegan por aviso en vivo (2026-12-18: antes se pedían
 * cada 4 s y era lo que más gastaba del servidor). Si el aviso no conecta, se
 * pregunta cada `FALLBACK_MS`; con el aviso andando, igual una vez por minuto
 * por si alguno se perdió.
 */
const FALLBACK_MS = 10_000;
const SAFETY_MS = 60_000;

const timeFmt = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit",
  minute: "2-digit",
});
const dayFmt = new Intl.DateTimeFormat("es-AR", {
  weekday: "long",
  day: "numeric",
  month: "long",
});
const dayKey = (iso: string) => new Date(iso).toDateString();

/** Duración del video en segundos (null si el navegador no lo puede leer). */
function videoSeconds(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "metadata";
    const done = (n: number | null) => {
      URL.revokeObjectURL(url);
      resolve(n);
    };
    v.onloadedmetadata = () =>
      done(Number.isFinite(v.duration) ? v.duration : null);
    v.onerror = () => done(null);
    v.src = url;
  });
}

/**
 * Chat en vivo de una consulta (pedido de Ale, 2026-11-25): la vendedora y el
 * operador conversan acá, con texto, fotos y audios, hasta dejar todo definido. Los
 * mensajes nuevos aparecen solos mientras está abierto (aviso en vivo).
 *
 * `footer` es para la acción del operador ("Crear cotización").
 */
export function InquiryChat({
  inquiryId,
  onZoom,
  onRead,
}: {
  inquiryId: string;
  /** Abrir una foto en grande. */
  onZoom: (url: string) => void;
  /** Se leyó la conversación: la lista puede sacar su numerito. */
  onRead?: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessageView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Video corto (hasta 30 s; sugerencia de Agustín, 2026-12-12).
  const videoRef = useRef<HTMLInputElement>(null);
  const [video, setVideo] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  // Fecha del último mensaje conocido: de ahí en adelante se piden los nuevos.
  const lastAt = useRef<string | null>(null);
  // ¿Estaba mirando el final? Solo entonces se baja solo al llegar algo.
  const atBottom = useRef(true);
  // Audio grabado acá mismo (sugerencia de Agustín, 2026-12-10).
  const onRecorderError = useCallback(
    (message: string) => toast(message, "danger"),
    [],
  );
  const rec = useAudioRecorder(onRecorderError);

  const append = useCallback((incoming: ChatMessageView[]) => {
    if (incoming.length === 0) return;
    setMessages((prev) => {
      const known = new Set((prev ?? []).map((m) => m.id));
      const fresh = incoming.filter((m) => !known.has(m.id));
      return fresh.length === 0 ? prev : [...(prev ?? []), ...fresh];
    });
    lastAt.current = incoming[incoming.length - 1]!.createdAt;
  }, []);

  // Pedir lo nuevo: lo llama el aviso en vivo (o el respaldo).
  const pullNew = useRef<() => void>(() => {});

  // Carga inicial; lo nuevo llega con `useRealtimePing` (abajo).
  useEffect(() => {
    let active = true;
    let busy = false;
    // Un aviso que llega mientras se está pidiendo no se pierde: al terminar
    // se pide otra vez (si no, ese mensaje tardaba hasta el próximo aviso).
    let again = false;
    const pull = async (first: boolean) => {
      if (!first && document.hidden) return;
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      try {
        const res = await getInquiryChatAction(
          inquiryId,
          first ? null : lastAt.current,
        );
        if (!active) return;
        if (!res.ok) {
          if (first) setFailed(true);
          return;
        }
        if (first) {
          setMessages(res.data);
          lastAt.current = res.data.at(-1)?.createdAt ?? null;
          onRead?.();
        } else {
          append(res.data);
        }
      } finally {
        busy = false;
        if (again && active) {
          again = false;
          void pull(false);
        }
      }
    };
    void pull(true);
    pullNew.current = () => void pull(false);
    return () => {
      active = false;
      pullNew.current = () => {};
    };
    // onRead queda afuera a propósito: cambia de identidad en cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inquiryId, append]);

  useRealtimePing(consultaTopic(inquiryId), () => pullNew.current(), {
    fallbackMs: FALLBACK_MS,
    safetyMs: SAFETY_MS,
  });

  // Al llegar mensajes: bajar al final si ya estaba ahí (o es la carga inicial).
  useEffect(() => {
    const el = listRef.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(
    () => () => {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
    },
    [photoUrl],
  );

  useEffect(
    () => () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    },
    [videoUrl],
  );

  async function pickVideo(file: File | null) {
    if (videoRef.current) videoRef.current.value = "";
    if (!file) {
      setVideo(null);
      setVideoUrl(null);
      return;
    }
    if (!chatVideoExt(file.type)) {
      toast("Ese archivo no es un video (MP4, MOV o WebM).", "danger");
      return;
    }
    if (file.size > MAX_CHAT_VIDEO_BYTES) {
      toast("El video pesa más de 50 MB. Mandá uno más corto.", "danger");
      return;
    }
    const secs = await videoSeconds(file);
    if (secs != null && secs > MAX_CHAT_VIDEO_SECONDS + 0.5) {
      toast(
        `El video dura ${Math.round(secs)} s. Se pueden mandar hasta ${MAX_CHAT_VIDEO_SECONDS} segundos.`,
        "danger",
      );
      return;
    }
    setVideo(file);
    setVideoUrl(URL.createObjectURL(file));
  }

  function pickPhoto(file: File | null) {
    setPhoto(file);
    setPhotoUrl(file ? URL.createObjectURL(file) : null);
  }

  async function send() {
    const body = text.trim();
    if ((!body && !photo && !rec.audio && !video) || sending || rec.recording)
      return;
    setSending(true);
    try {
      let videoPath: string | null = null;
      if (video) {
        // El video va directo al bucket (no pasa por el servidor).
        const prep = await prepareChatVideoUploadAction(
          inquiryId,
          video.type,
          video.size,
        );
        if (!prep.ok) {
          toast(prep.error.message, "danger");
          return;
        }
        const up = await fetch(prep.data.signedUrl, {
          method: "PUT",
          headers: { "content-type": video.type },
          body: video,
        });
        if (!up.ok) {
          toast("No se pudo subir el video. Probá de nuevo.", "danger");
          return;
        }
        videoPath = prep.data.path;
      }
      const fd = new FormData();
      if (videoPath) fd.set("videoPath", videoPath);
      fd.set("inquiryId", inquiryId);
      fd.set("body", body);
      if (photo) {
        // Una foto de celular pesa varios MB: se achica antes de subir.
        fd.set("file", await compressImageToWebp(photo, 1600));
      }
      if (rec.audio) {
        const ext = chatAudioExt(rec.audio.blob.type) ?? "webm";
        fd.set(
          "audio",
          new File([rec.audio.blob], `audio.${ext}`, {
            type: rec.audio.blob.type,
          }),
        );
      }
      const res = await sendInquiryMessageAction(fd);
      if (!res.ok) {
        toast(res.error.message, "danger");
        return;
      }
      atBottom.current = true;
      append([res.data]);
      setText("");
      pickPhoto(null);
      void pickVideo(null);
      rec.clear();
      if (fileRef.current) fileRef.current.value = "";
    } catch {
      toast("No se pudo enviar. Probá de nuevo.", "danger");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div
        ref={listRef}
        className="flex flex-col gap-2 overflow-y-auto rounded-md border border-[var(--border)] p-3"
        style={{ height: "min(52vh, 460px)" }}
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        }}
        aria-live="polite"
      >
        {failed ? (
          <p className="text-dim m-auto text-center text-sm">
            No se pudo cargar el chat. Cerralo y volvé a abrirlo.
          </p>
        ) : messages === null ? (
          <p className="text-faint m-auto text-sm">Cargando…</p>
        ) : messages.length === 0 ? (
          <p className="text-dim m-auto max-w-xs text-center text-sm">
            Todavía no hay mensajes. Escribile al equipo por acá: lo ven al
            instante.
          </p>
        ) : (
          messages.map((m, i) => {
            const newDay =
              i === 0 ||
              dayKey(messages[i - 1]!.createdAt) !== dayKey(m.createdAt);
            return (
              <div key={m.id} className="flex flex-col gap-2">
                {newDay ? (
                  <div className="text-faint self-center text-[11px] capitalize">
                    {dayFmt.format(new Date(m.createdAt))}
                  </div>
                ) : null}
                <div
                  className={cn(
                    "flex max-w-[82%] flex-col gap-1 rounded-xl px-3 py-2",
                    m.mine ? "self-end" : "self-start",
                  )}
                  style={{
                    background: m.mine
                      ? "rgba(var(--gold-rgb), 0.16)"
                      : "var(--surface-2)",
                  }}
                >
                  {!m.mine ? (
                    <span
                      className="text-[11.5px] font-semibold"
                      style={{ color: "var(--gold-bright)" }}
                    >
                      {m.author}
                    </span>
                  ) : null}
                  {m.image ? (
                    <button
                      type="button"
                      className="cursor-zoom-in p-0"
                      aria-label="Ver la foto en grande"
                      onClick={() => onZoom(m.image!)}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={m.image}
                        alt=""
                        loading="lazy"
                        className="max-h-56 w-auto max-w-full rounded-lg"
                      />
                    </button>
                  ) : null}
                  {m.video ? (
                    <>
                      <video
                        controls
                        playsInline
                        preload="metadata"
                        src={m.video}
                        className="max-h-64 w-auto max-w-full rounded-lg"
                      />
                      <ShareVideoButton url={m.video} className="self-start" />
                    </>
                  ) : null}
                  {m.audio ? (
                    <audio
                      controls
                      preload="metadata"
                      src={m.audio}
                      className="h-10 w-[240px] max-w-full"
                    />
                  ) : null}
                  {m.body ? (
                    <p className="text-sm break-words whitespace-pre-wrap">
                      {m.body}
                    </p>
                  ) : null}
                  <time className="text-faint self-end text-[10.5px]">
                    {timeFmt.format(new Date(m.createdAt))}
                  </time>
                </div>
              </div>
            );
          })
        )}
      </div>

      {photoUrl ? (
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photoUrl}
            alt="Foto para enviar"
            className="h-16 w-16 rounded-md object-cover"
          />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              pickPhoto(null);
              if (fileRef.current) fileRef.current.value = "";
            }}
          >
            Quitar foto
          </button>
        </div>
      ) : null}

      {videoUrl ? (
        <div className="flex items-center gap-3">
          <video
            src={videoUrl}
            muted
            playsInline
            className="h-16 w-24 rounded-md object-cover"
          />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void pickVideo(null)}
          >
            Quitar video
          </button>
        </div>
      ) : null}

      {rec.recording ? (
        <div
          className="flex flex-wrap items-center gap-3 rounded-md border border-[var(--border)] px-3 py-2"
          role="status"
        >
          <span className="text-danger animate-pulse text-sm font-semibold">
            ● Grabando {formatSeconds(rec.seconds)}
          </span>
          <span className="text-faint text-[11.5px]">
            hasta {formatSeconds(MAX_AUDIO_SECONDS)}
          </span>
          <span className="ml-auto flex gap-2">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={rec.cancel}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={rec.stop}
            >
              Listo
            </button>
          </span>
        </div>
      ) : rec.audio ? (
        <div className="flex flex-wrap items-center gap-3">
          <audio
            controls
            src={rec.audio.url}
            className="h-10 w-[240px] max-w-full"
          />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={rec.clear}
          >
            Quitar audio
          </button>
        </div>
      ) : null}

      <div className="flex items-end gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => pickPhoto(e.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          className="btn btn-secondary"
          title="Adjuntar una foto"
          aria-label="Adjuntar una foto"
          onClick={() => fileRef.current?.click()}
        >
          📷
        </button>
        <input
          ref={videoRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/3gpp"
          className="hidden"
          onChange={(e) => void pickVideo(e.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          className="btn btn-secondary"
          title={`Adjuntar un video (hasta ${MAX_CHAT_VIDEO_SECONDS} s)`}
          aria-label="Adjuntar un video"
          disabled={sending}
          onClick={() => videoRef.current?.click()}
        >
          🎥
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          title="Grabar un audio"
          aria-label="Grabar un audio"
          disabled={rec.recording || sending}
          onClick={() => {
            rec.clear();
            void rec.start();
          }}
        >
          🎤
        </button>
        <textarea
          className="textarea"
          rows={1}
          style={{ minHeight: 42, maxHeight: 140, resize: "none" }}
          maxLength={MAX_CHAT_BODY}
          placeholder="Escribí un mensaje…"
          aria-label="Mensaje"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter envía; Shift+Enter hace un salto de línea.
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          onPaste={(e) => {
            // Pegar una captura de pantalla la adjunta.
            const file = [...e.clipboardData.files].find((f) =>
              f.type.startsWith("image/"),
            );
            if (file) {
              e.preventDefault();
              pickPhoto(file);
            }
          }}
        />
        <button
          type="button"
          className="btn btn-primary"
          disabled={
            sending ||
            rec.recording ||
            (!text.trim() && !photo && !rec.audio && !video)
          }
          onClick={() => void send()}
        >
          {sending ? (video ? "Subiendo video…" : "Enviando…") : "Enviar"}
        </button>
      </div>
    </div>
  );
}
