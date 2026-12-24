"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";
import { deleteChatAction } from "../actions";
import {
  designFileName,
  extractScad,
  fixRequest,
  isWritingScad,
  stripScad,
  type DesignColor,
} from "../design";
import { ModelPreview } from "./model-preview";
import {
  DESIGN_MODEL,
  DESIGN_MODEL_LABEL,
  IA_EFFORTS,
  IA_MODELS,
  type BudgetStatus,
  type IaEffort,
  type IaKind,
  type IaModel,
} from "../pricing";

type FileRef = { id: string; name: string };
type Attached = FileRef & { mime: string };

export type ChatMessageView = {
  role: "user" | "assistant";
  body: string;
  files: FileRef[];
  costUsd: number | null;
  model: string | null;
  effort: string | null;
  note?: string;
};

/** Lo que manda el servidor, una línea JSON por evento. */
type ServerEvent =
  | { type: "text"; delta: string }
  | { type: "status"; text: string }
  | {
      type: "done";
      chatId: string;
      costUsd: number;
      files: FileRef[];
      budget: BudgetStatus | null;
      note?: string;
    }
  | { type: "error"; message: string; budget?: BudgetStatus | null };

const usd = (n: number, digits = 2) =>
  `US$ ${n.toLocaleString("es-AR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
/** Una respuesta suele costar centavos: se muestran más decimales. */
const usdSmall = (n: number) => usd(n, n < 0.1 ? 4 : 2);
const dayMonth = (key: string) => {
  const [, m, d] = key.split("-");
  return `${Number(d)}/${Number(m)}`;
};
const modelLabel = (id: string | null) =>
  id === DESIGN_MODEL
    ? DESIGN_MODEL_LABEL
    : (IA_MODELS.find((m) => m.id === id)?.label ?? id ?? "");
const effortLabel = (id: string | null) =>
  IA_EFFORTS.find((e) => e.id === id)?.label ?? id ?? "";

/**
 * Chat del asistente IA con saldo (pedido de Ale, 2026-12-05). La persona
 * elige modelo y esfuerzo, adjunta archivos y ve lo que costó cada respuesta
 * y cuánto le queda.
 *
 * Con `kind="design3d"` es la sección «Diseño 3D» (pedido de Ale,
 * 2026-12-23): mismo saldo y mismas conversaciones guardadas, pero siempre con
 * Opus 5.6 y cada respuesta trae la pieza para verla en 3D y bajar el STL.
 */
export function IaChat({
  kind = "chat",
  configured,
  budget,
  budgetKnown,
  chats,
  chatId,
  initialMessages,
  initialModel,
  initialEffort,
  palette = [],
}: {
  kind?: IaKind;
  configured: boolean;
  budget: BudgetStatus | null;
  /** false si no se pudo leer el saldo (base lenta): no se afirma "sin saldo". */
  budgetKnown: boolean;
  chats: Array<{ id: string; title: string }>;
  chatId: string | null;
  initialMessages: ChatMessageView[];
  initialModel: IaModel;
  initialEffort: IaEffort;
  /** Diseño 3D: colores de filamento del taller para pintar las partes. */
  palette?: DesignColor[];
}) {
  const router = useRouter();
  const design = kind === "design3d";
  const base = design ? "/admin/ia/3d" : "/admin/ia";
  const [messages, setMessages] = useState(initialMessages);
  const [liveBudget, setLiveBudget] = useState<BudgetStatus | null>(null);
  const [model, setModel] = useState(initialModel);
  const [effort, setEffort] = useState(initialEffort);
  const [input, setInput] = useState("");
  const [attached, setAttached] = useState<Attached[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [streaming, setStreaming] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Arrastrar archivos al chat (pedido de Agustín). El contador evita que el
  // recuadro parpadee al pasar por arriba de los elementos de adentro.
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);

  const current = liveBudget ?? budget;
  const total = current ? current.limitUsd + current.topupUsd : 0;
  const outOfBudget = current !== null && current.availableUsd < 0.01;
  const canWrite =
    configured && current !== null && !outOfBudget && !busy && !uploading;

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, streaming, status]);

  async function attach(files: FileList | null) {
    if (!files || files.length === 0) return;
    if (attached.length >= 5) {
      setError("Podés adjuntar hasta 5 archivos por mensaje.");
      return;
    }
    setError(null);
    setUploading(true);
    try {
      for (const file of Array.from(files).slice(0, 5 - attached.length)) {
        const form = new FormData();
        form.append("file", file);
        const res = await fetch("/api/admin/ia/upload", {
          method: "POST",
          body: form,
        });
        const data = (await res.json().catch(() => null)) as
          | (Attached & { error?: string })
          | null;
        if (!res.ok || !data?.id) {
          setError(
            res.status === 413
              ? `"${file.name}" pesa más de 4 MB.`
              : (data?.error ?? `No se pudo subir "${file.name}".`),
          );
          break;
        }
        setAttached((prev) => [
          ...prev,
          { id: data.id, name: data.name, mime: data.mime },
        ]);
      }
    } catch {
      setError("No hubo conexión para subir el archivo.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function send(override?: string) {
    const text = (override ?? input).trim();
    if ((!text && attached.length === 0) || !canWrite) return;
    const files = attached;
    setError(null);
    setInput("");
    setAttached([]);
    setBusy(true);
    setStreaming("");
    setStatus("Pensando…");
    const before = messages;
    setMessages([
      ...before,
      {
        role: "user",
        body: text,
        files: files.map(({ id, name }) => ({ id, name })),
        costUsd: null,
        model: null,
        effort: null,
      },
    ]);

    // El turno falló: se saca la pregunta de la lista y vuelve al cuadro de
    // texto para reintentar (en el servidor tampoco quedó guardada).
    const rollback = (message: string) => {
      setMessages(before);
      setInput(text);
      setAttached(files);
      setError(message);
    };

    let answer = "";
    let finished = false;
    try {
      const res = await fetch("/api/admin/ia/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chatId, kind, text, model, effort, files }),
      });
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        rollback(data?.error ?? "El asistente no pudo responder.");
        return;
      }

      const handle = (event: ServerEvent) => {
        if (event.type === "text") {
          answer += event.delta;
          setStreaming(answer);
          setStatus(null);
        } else if (event.type === "status") {
          setStatus(event.text);
        } else if (event.type === "done") {
          finished = true;
          if (event.budget) setLiveBudget(event.budget);
          setMessages((prev) => [
            ...prev,
            {
              role: "assistant",
              body: answer.trim(),
              files: event.files,
              costUsd: event.costUsd,
              model: design ? DESIGN_MODEL : model,
              effort,
              note: event.note,
            },
          ]);
          if (chatId === null) {
            // Conversación nueva: pasa a tener su dirección propia.
            router.replace(`${base}?c=${event.chatId}`, { scroll: false });
          } else {
            router.refresh();
          }
        } else {
          finished = true;
          if (event.budget) setLiveBudget(event.budget);
          rollback(event.message);
        }
      };

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (line) handle(JSON.parse(line) as ServerEvent);
        }
      }
      if (!finished) {
        rollback(
          "Se cortó la conexión antes de terminar. Recargá la página: si la respuesta llegó a guardarse, va a estar.",
        );
      }
    } catch {
      if (!finished) {
        rollback(
          "Se cortó la conexión. Recargá la página: si la respuesta llegó a guardarse, va a estar.",
        );
      }
    } finally {
      setBusy(false);
      setStreaming("");
      setStatus(null);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[250px_minmax(0,1fr)]">
      {/* Conversaciones */}
      <aside className="ui-card flex max-h-56 flex-col gap-1 overflow-y-auto p-2 lg:max-h-[calc(100dvh-230px)]">
        <Link
          href={base}
          className={cn(
            "btn btn-sm mb-1",
            chatId ? "btn-secondary" : "btn-primary",
          )}
        >
          {design ? "+ Pieza nueva" : "+ Conversación nueva"}
        </Link>
        {chats.length === 0 ? (
          <div className="text-dim px-2 py-3 text-xs">
            {design
              ? "Las piezas que diseñes van a quedar guardadas acá."
              : "Tus conversaciones van a quedar guardadas acá."}
          </div>
        ) : null}
        {chats.map((c) => (
          <div
            key={c.id}
            className="group flex items-center gap-1 rounded-md"
            style={c.id === chatId ? { background: "var(--hover)" } : undefined}
          >
            <Link
              href={`${base}?c=${c.id}`}
              className="text-fg min-w-0 flex-1 truncate px-2 py-2 text-[13px]"
              title={c.title}
            >
              {c.title}
            </Link>
            <button
              type="button"
              className="text-dim hover:text-danger px-2 py-2 opacity-70 hover:opacity-100"
              aria-label={`Eliminar la conversación "${c.title}"`}
              title="Eliminar"
              onClick={() => setToDelete(c)}
            >
              <svg
                viewBox="0 0 24 24"
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
              </svg>
            </button>
          </div>
        ))}
      </aside>

      {/* Chat */}
      <section
        className="ui-card relative flex h-[calc(100dvh-230px)] min-h-[460px] flex-col overflow-hidden p-0"
        onDragEnter={(e) => {
          if (!canWrite || !e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          dragDepth.current += 1;
          setDragging(true);
        }}
        onDragOver={(e) => {
          // Sin esto el navegador abre el archivo en vez de soltarlo acá.
          if (e.dataTransfer.types.includes("Files")) e.preventDefault();
        }}
        onDragLeave={() => {
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDragging(false);
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          if (canWrite) void attach(e.dataTransfer.files);
        }}
      >
        {dragging ? (
          <div
            className="pointer-events-none absolute inset-2 z-10 flex items-center justify-center rounded-lg border-2 border-dashed text-sm font-medium"
            style={{
              borderColor: "var(--gold)",
              background: "rgba(var(--gold-rgb), 0.1)",
              color: "var(--text)",
            }}
          >
            {design
              ? "Soltá la foto o el boceto de la pieza o la figura (hasta 4 MB)"
              : "Soltá los archivos para adjuntarlos (hasta 4 MB cada uno)"}
          </div>
        ) : null}
        {/* Saldo */}
        <div
          className="border-b px-4 py-3"
          style={{ borderColor: "var(--border)" }}
        >
          {current ? (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[13px]">
                <span>
                  Te quedan <b>{usd(current.availableUsd)}</b>
                  <span className="text-dim">
                    {" "}
                    · gastaste {usd(current.spentUsd)} de {usd(total)}
                  </span>
                </span>
                <span className="text-dim text-xs">
                  Se renueva el {dayMonth(current.renewsOn)}
                </span>
              </div>
              <div
                className="mt-2 h-1.5 overflow-hidden rounded-full"
                style={{ background: "var(--hover)" }}
                role="progressbar"
                aria-label="Saldo gastado"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={
                  total > 0
                    ? Math.min(
                        100,
                        Math.round((current.spentUsd / total) * 100),
                      )
                    : 0
                }
              >
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${total > 0 ? Math.min(100, (current.spentUsd / total) * 100) : 0}%`,
                    background: outOfBudget ? "var(--danger)" : "var(--gold)",
                  }}
                />
              </div>
            </>
          ) : (
            <div className="text-dim text-[13px]">
              {budgetKnown
                ? "Todavía no tenés saldo asignado para el asistente. Pedíselo a Ale."
                : "No pudimos leer tu saldo. Recargá la página en unos segundos."}
            </div>
          )}
        </div>

        {/* Mensajes */}
        <div ref={listRef} className="flex-1 space-y-4 overflow-y-auto p-4">
          {messages.length === 0 && !busy ? (
            <div className="text-dim mx-auto max-w-md py-10 text-center text-sm">
              {design
                ? "Describí la pieza con sus medidas (por ejemplo: «un llavero redondo de 4 cm con el nombre Sofi en relieve») o adjuntá una foto o un boceto. También hace figuras (personajes, animales, muñecos) con estilo de juguete de diseño. Sale separada por colores: los toma de la foto o de lo que le digas, y después le cambiás el color a cada parte con los filamentos del taller. La ves en 3D, pedís cambios y la bajás lista para imprimir."
                : "Preguntá lo que quieras. Podés pedir un Excel, un PDF o un documento, adjuntar una foto o un archivo (también arrastrándolo acá), o pedir que busque algo en la web."}
            </div>
          ) : null}
          {messages.map((m, i) => (
            <MessageBubble
              key={i}
              message={m}
              design={design}
              latest={i === messages.length - 1}
              palette={palette}
              chatId={chatId}
              fileName={designFileName(
                chats.find((c) => c.id === chatId)?.title ??
                  messages.find((x) => x.role === "user")?.body ??
                  "",
              )}
              onFix={
                canWrite && i === messages.length - 1
                  ? (err) => void send(fixRequest(err))
                  : undefined
              }
            />
          ))}
          {busy ? (
            <div className="mr-auto max-w-[92%]">
              {streaming ? (
                <div className="ia-md text-[14px] leading-relaxed">
                  <Md>{design ? stripScad(streaming) : streaming}</Md>
                </div>
              ) : null}
              <div className="text-dim mt-1 text-[13px]" role="status">
                {status ??
                  (design && isWritingScad(streaming)
                    ? "Modelando la pieza…"
                    : "Escribiendo…")}
              </div>
            </div>
          ) : null}
          {error ? (
            <div
              role="alert"
              className="mr-auto max-w-[92%] rounded-lg px-3 py-2 text-[13px]"
              style={{
                background: "rgba(217, 106, 90, 0.12)",
                color: "var(--danger)",
              }}
            >
              {error}
            </div>
          ) : null}
        </div>

        {/* Redacción */}
        <form
          className="border-t p-3"
          style={{ borderColor: "var(--border)" }}
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {attached.length > 0 ? (
            <div className="mb-2 flex flex-wrap gap-2">
              {attached.map((f) => (
                <span key={f.id} className="badge badge-neutral gap-1.5">
                  {f.name}
                  <button
                    type="button"
                    aria-label={`Quitar ${f.name}`}
                    onClick={() =>
                      setAttached((prev) => prev.filter((x) => x.id !== f.id))
                    }
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                void send();
              }
            }}
            rows={2}
            maxLength={60_000}
            placeholder={
              !configured
                ? "El asistente todavía no está configurado."
                : outOfBudget
                  ? `Te quedaste sin saldo. Se renueva el ${dayMonth(current!.renewsOn)}.`
                  : design
                    ? "Describí la pieza o la figura, o pedí un cambio…  (Enter envía)"
                    : "Escribí tu mensaje…  (Enter envía, Shift+Enter baja de línea)"
            }
            aria-label="Mensaje"
            className="textarea max-h-48 min-h-[52px] resize-y text-sm"
            disabled={!configured || current === null || outOfBudget}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              accept={
                design
                  ? "image/jpeg,image/png,image/webp,image/gif,application/pdf"
                  : undefined
              }
              onChange={(e) => void attach(e.target.files)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!canWrite || attached.length >= 5}
              onClick={() => fileRef.current?.click()}
            >
              {uploading ? "Subiendo…" : design ? "Adjuntar foto" : "Adjuntar"}
            </button>
            {design ? (
              <span className="badge badge-neutral">{DESIGN_MODEL_LABEL}</span>
            ) : null}
            <select
              hidden={design}
              className="select w-auto py-2 text-[13px]"
              aria-label="Modelo"
              value={model}
              disabled={busy}
              onChange={(e) => setModel(e.target.value as IaModel)}
            >
              {IA_MODELS.map((m) => (
                <option key={m.id} value={m.id} title={m.hint}>
                  {m.label}
                </option>
              ))}
            </select>
            <select
              className="select w-auto py-2 text-[13px]"
              aria-label="Esfuerzo"
              value={effort}
              disabled={busy}
              onChange={(e) => setEffort(e.target.value as IaEffort)}
            >
              {IA_EFFORTS.map((e) => (
                <option key={e.id} value={e.id}>
                  Esfuerzo: {e.label}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="btn btn-primary btn-sm ml-auto"
              disabled={!canWrite || (!input.trim() && attached.length === 0)}
            >
              {busy ? "Respondiendo…" : "Enviar"}
            </button>
          </div>
          <div className="text-faint mt-2 text-[11.5px]">
            {design
              ? "Cada versión de la pieza gasta de tu saldo (unos centavos de dólar). Verla, girarla y bajarla no gasta nada."
              : IA_MODELS.find((m) => m.id === model)?.hint}{" "}
            Más esfuerzo piensa mejor, tarda más y gasta más saldo.
          </div>
        </form>
      </section>

      <ConfirmDialog
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        title="¿Eliminar la conversación?"
        description={`"${toDelete?.title ?? ""}" se borra con sus archivos y no se puede recuperar. Lo que ya gastaste no cambia.`}
        onConfirm={async () => {
          if (!toDelete) return;
          const res = await deleteChatAction(toDelete.id);
          if (!res.ok) throw new Error(res.error.message);
          if (toDelete.id === chatId) router.replace(base);
          else router.refresh();
        }}
      />
    </div>
  );
}

/** Markdown de las respuestas. Los links se abren en otra pestaña. */
function Md({ children }: { children: string }) {
  return (
    <Markdown
      remarkPlugins={[remarkGfm]}
      components={{
        a: ({ href, children: label }) => (
          <a href={href} target="_blank" rel="noopener noreferrer">
            {label}
          </a>
        ),
      }}
    >
      {children}
    </Markdown>
  );
}

function MessageBubble({
  message: m,
  design = false,
  latest = false,
  fileName = "pieza",
  onFix,
  palette,
  chatId = null,
}: {
  message: ChatMessageView;
  design?: boolean;
  /** La última respuesta arma su vista 3D sola; las anteriores, a pedido. */
  latest?: boolean;
  fileName?: string;
  onFix?: (error: string) => void;
  palette?: DesignColor[];
  chatId?: string | null;
}) {
  const scad = design && m.role === "assistant" ? extractScad(m.body) : null;
  const body = design && m.role === "assistant" ? stripScad(m.body) : m.body;
  if (m.role === "user") {
    return (
      <div
        className="ml-auto max-w-[85%] rounded-lg px-3 py-2 text-[14px] leading-relaxed whitespace-pre-wrap"
        style={{
          background: "rgba(var(--gold-rgb), 0.16)",
          color: "var(--text)",
        }}
      >
        {m.body}
        {m.files.length > 0 ? (
          <div className="text-dim mt-1 text-xs">
            Adjunto: {m.files.map((f) => f.name).join(", ")}
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <div className={cn("mr-auto", scad ? "w-full" : "max-w-[92%]")}>
      {body ? (
        <div className="ia-md text-[14px] leading-relaxed">
          <Md>{body}</Md>
        </div>
      ) : null}
      {scad ? (
        <ModelPreview
          key={scad}
          scad={scad}
          name={fileName}
          auto={latest}
          onFix={onFix}
          palette={palette}
          storageKey={chatId}
        />
      ) : null}
      {m.files.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {m.files.map((f) => (
            <a
              key={f.id}
              href={`/api/admin/ia/files/${f.id}`}
              download={f.name}
              className="btn btn-secondary btn-sm"
            >
              Descargar {f.name}
            </a>
          ))}
        </div>
      ) : null}
      {m.note ? <div className="text-dim mt-1 text-xs">{m.note}</div> : null}
      {m.costUsd !== null ? (
        <div className="text-faint mt-1 text-[11.5px]">
          {usdSmall(m.costUsd)} · {modelLabel(m.model)} · esfuerzo{" "}
          {effortLabel(m.effort).toLowerCase()}
        </div>
      ) : null}
    </div>
  );
}
