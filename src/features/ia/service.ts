import Anthropic from "@anthropic-ai/sdk";
import type { BetaMessageStream } from "@anthropic-ai/sdk/lib/BetaMessageStream";
import type * as Beta from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { env } from "@/core/config/env";
import type { AiFileRef } from "@/core/db/schema";
import { dayKeyAr } from "@/lib/date-ar";
import {
  addUsage,
  budgetStatus,
  costOfResponse,
  DESIGN_MODEL,
  keyToDate,
  maxTokensFor,
  periodStartKey,
  ZERO_USAGE,
  type BudgetStatus,
  type IaEffort,
  type IaKind,
  type IaModel,
  type UsageTotals,
} from "./pricing";
import { designSystem, type DesignColor } from "./design";
import { listFilamentCatalog } from "@/features/inventory/repository";
import * as repo from "./repository";

/**
 * Asistente IA con saldo (pedido de Ale, 2026-12-05): Claude de uso general
 * para el equipo, sin contexto de Hefesto. Cada persona elige modelo y
 * esfuerzo, puede pedir archivos y ve lo que gasta.
 *
 * Usa una key APARTE (ANTHROPIC_OPERATOR_API_KEY), de un workspace propio en
 * la consola de Anthropic con su tope mensual: ese tope es el freno de verdad;
 * el saldo de acá es lo que se le muestra a la persona y lo que corta antes.
 */

/**
 * Colores de filamento del taller con su tono, para Diseño 3D. Si la base no
 * responde se sigue sin ellos: la pieza sale igual, con colores libres.
 */
export async function loadDesignColors(): Promise<DesignColor[]> {
  try {
    const rows = await listFilamentCatalog("color");
    return rows.flatMap((r) =>
      r.hex && /^#[0-9a-f]{6}$/i.test(r.hex)
        ? [{ name: r.name, hex: r.hex.toLowerCase() }]
        : [],
    );
  } catch {
    return [];
  }
}

export function isIaConfigured(): boolean {
  return Boolean(env.ANTHROPIC_OPERATOR_API_KEY);
}

let cached: Anthropic | null = null;
export function iaClient(): Anthropic {
  cached ??= new Anthropic({ apiKey: env.ANTHROPIC_OPERATOR_API_KEY });
  return cached;
}

/** Saldo de la persona, o null si el dueño no le asignó ninguno. */
export async function getBudgetStatus(
  profileId: string,
): Promise<BudgetStatus | null> {
  const budget = await repo.findBudget(profileId);
  if (!budget) return null;
  const since = keyToDate(periodStartKey(budget.renewalDay));
  return budgetStatus(budget, await repo.sumSpentSince(profileId, since));
}

/* ---------- Un turno de conversación ---------- */

export type UploadedFile = { id: string; name: string; mime: string };

export type TurnEvent =
  | { type: "text"; delta: string }
  | { type: "status"; text: string }
  | {
      type: "done";
      chatId: string;
      title: string;
      costUsd: number;
      files: AiFileRef[];
      budget: BudgetStatus | null;
      note?: string;
    }
  | { type: "error"; message: string; budget?: BudgetStatus | null };

export class IaError extends Error {}

const SYSTEM = (today: string) =>
  `Sos un asistente de uso general. Respondé en el idioma en que te escriban (por defecto, español rioplatense). Hoy es ${today}.

Podés buscar en la web y ejecutar código. Cuando te pidan un archivo (Excel, Word, PDF, imagen, CSV, código, etc.), generalo con código y guardalo en el directorio $OUTPUT_DIR: lo que quede ahí le llega a la persona como archivo para descargar. No pegues el contenido entero del archivo en la respuesta; contá en pocas líneas qué tiene.`;

const TOOLS: Beta.BetaToolUnion[] = [
  { type: "code_execution_20260521", name: "code_execution" },
  { type: "web_search_20260318", name: "web_search", max_uses: 8 },
  { type: "web_fetch_20260318", name: "web_fetch", max_uses: 8 },
];

/** Cómo va cada tipo de archivo subido en el mensaje. */
function fileBlock(f: UploadedFile): Beta.BetaContentBlockParam {
  // Los formatos de imagen que Claude mira directo; el resto va como archivo.
  if (/^image\/(jpeg|png|gif|webp)$/.test(f.mime)) {
    return { type: "image", source: { type: "file", file_id: f.id } };
  }
  if (f.mime === "application/pdf" || f.mime === "text/plain") {
    return {
      type: "document",
      source: { type: "file", file_id: f.id },
      title: f.name,
    };
  }
  // El resto (Excel, CSV, Word, zip…) va al entorno donde Claude ejecuta código.
  return { type: "container_upload", file_id: f.id };
}

function statusFor(block: Beta.BetaContentBlock): string | null {
  if (block.type === "thinking") return "Pensando…";
  if (block.type !== "server_tool_use") return null;
  if (block.name === "web_search") return "Buscando en la web…";
  if (block.name === "web_fetch") return "Leyendo una página…";
  return "Ejecutando código…";
}

function generatedFileIds(content: Beta.BetaContentBlock[]): string[] {
  const ids: string[] = [];
  for (const block of content) {
    if (
      block.type === "bash_code_execution_tool_result" &&
      block.content.type === "bash_code_execution_result"
    ) {
      for (const out of block.content.content) ids.push(out.file_id);
    }
  }
  return ids;
}

function apiErrorMessage(error: unknown): string {
  if (error instanceof IaError) return error.message;
  if (error instanceof Anthropic.AuthenticationError) {
    return "La key de la API no es válida. Avisale a Ale.";
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return "La API rechazó el pedido (sin permiso o sin crédito). Avisale a Ale.";
  }
  if (error instanceof Anthropic.RateLimitError) {
    return "La API está con mucho uso o se llegó al tope del mes. Probá en un rato.";
  }
  if (error instanceof Anthropic.BadRequestError) {
    return /credit|billing/i.test(error.message)
      ? "La cuenta de la API se quedó sin crédito. Avisale a Ale."
      : "La API no aceptó el pedido. Probá de nuevo o empezá otra conversación.";
  }
  if (error instanceof Anthropic.APIUserAbortError) {
    return "La respuesta tardó demasiado y se cortó. Probá con un esfuerzo más bajo o un pedido más corto.";
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return "No hubo conexión con la API. Probá de nuevo.";
  }
  if (error instanceof Anthropic.APIError) {
    return `La API devolvió un error (${error.status ?? "?"}). Probá en un momento.`;
  }
  return "El asistente no pudo responder. Probá en un momento.";
}

/** Corta antes del límite de 300 s de la función, con margen para guardar. */
const TURN_DEADLINE_MS = 270_000;
/** Una respuesta con herramientas del servidor puede venir en varias partes. */
const MAX_PARTS = 8;

/**
 * Manda el mensaje a Claude y va avisando por `emit`. Registra SIEMPRE lo que
 * se gastó, aunque la respuesta falle a mitad de camino. No lanza: los errores
 * salen como evento.
 */
export async function runTurn(
  input: {
    profileId: string;
    chatId: string | null;
    text: string;
    files: UploadedFile[];
    kind?: IaKind;
    model: IaModel;
    effort: IaEffort;
  },
  emit: (event: TurnEvent) => void,
): Promise<void> {
  const { profileId, effort } = input;
  // Se sabe recién al leer la conversación: Diseño 3D usa siempre Opus 5.6.
  let model: string = input.model;
  let spent: UsageTotals = { ...ZERO_USAGE };
  let chatId = input.chatId;
  let stream = null as BetaMessageStream | null;
  let streamedChars = 0;
  const deadline = setTimeout(() => stream?.abort(), TURN_DEADLINE_MS);

  try {
    const budget = await getBudgetStatus(profileId);
    if (!budget) {
      throw new IaError("Todavía no tenés saldo asignado. Pedíselo a Ale.");
    }
    if (budget.availableUsd < 0.01) {
      throw new IaError(
        `Te quedaste sin saldo. Se renueva el ${formatKey(budget.renewsOn)}, o pedile a Ale que te recargue.`,
      );
    }

    let chat = chatId ? await repo.findChat(chatId, profileId) : null;
    if (chatId && !chat) throw new IaError("Esa conversación ya no existe.");
    const history = chat ? await repo.listMessages(chat.id) : [];
    // Una conversación que ya existe sigue siendo de la sección donde nació.
    const kind: IaKind =
      (chat ? chat.kind : input.kind) === "design3d" ? "design3d" : "chat";
    const design = kind === "design3d";
    if (design) model = DESIGN_MODEL;
    chat ??= await repo.insertChat({
      ownerId: profileId,
      title:
        input.text.replace(/\s+/g, " ").slice(0, 60) ||
        (design ? "Pieza desde una foto" : "Archivo"),
      kind,
      model,
      effort,
    });
    chatId = chat.id;

    if (
      design &&
      input.files.some(
        (f) =>
          !/^image\/(jpeg|png|gif|webp)$/.test(f.mime) &&
          f.mime !== "application/pdf",
      )
    ) {
      throw new IaError(
        "En Diseño 3D solo se pueden adjuntar fotos (JPG, PNG, WebP) o un PDF.",
      );
    }

    // Diseño 3D: Opus elige entre los filamentos que el taller tiene cargados.
    const shopColors = design ? await loadDesignColors() : [];

    const userContent: Beta.BetaContentBlockParam[] = [
      ...input.files.map(fileBlock),
      {
        type: "text",
        text:
          input.text ||
          (design
            ? "Hacé esta pieza a partir de lo que adjunto."
            : "Mirá el archivo adjunto."),
      },
    ];
    const messages: Beta.BetaMessageParam[] = [
      ...history.map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content as Beta.BetaContentBlockParam[],
      })),
      { role: "user", content: userContent },
    ];

    let container =
      chat.containerId &&
      chat.containerExpiresAt &&
      chat.containerExpiresAt.getTime() > Date.now() + 60_000
        ? chat.containerId
        : null;
    let containerExpiresAt: Date | null = chat.containerExpiresAt;

    const assistantContent: Beta.BetaContentBlock[] = [];
    let stopReason: Beta.BetaMessage["stop_reason"] = null;

    for (let part = 0; part < MAX_PARTS; part++) {
      const available = Math.max(0, budget.availableUsd - spent.costUsd);
      const params: Beta.BetaMessageStreamParams = {
        model,
        max_tokens: maxTokensFor(model, available),
        system: design ? designSystem(shopColors) : SYSTEM(dayKeyAr()),
        messages,
        // Diseño 3D no usa herramientas: el modelo se arma en el navegador.
        ...(design ? {} : { tools: TOOLS }),
        output_config: { effort },
        // Guarda en caché la conversación: los turnos siguientes pagan la
        // décima parte por lo ya enviado.
        cache_control: { type: "ephemeral" },
        // Si el modelo elegido rechaza el pedido por sus filtros, la API lo
        // reintenta sola en otro modelo (se cobra a precio de ese modelo).
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        ...(container ? { container } : {}),
      };

      let final: Beta.BetaMessage;
      try {
        final = await streamOnce(params);
      } catch (error) {
        // El entorno de código venció: se sigue en uno nuevo.
        if (
          part === 0 &&
          container &&
          error instanceof Anthropic.APIError &&
          (error.status === 400 || error.status === 404) &&
          /container/i.test(error.message)
        ) {
          container = null;
          final = await streamOnce({ ...params, container: undefined });
        } else {
          throw error;
        }
      }

      spent = addUsage(spent, costOfResponse(model, final.usage));
      assistantContent.push(...final.content);
      if (final.container) {
        container = final.container.id;
        containerExpiresAt = new Date(final.container.expires_at);
      }
      stopReason = final.stop_reason;
      if (stopReason !== "pause_turn") break;
      // La API pausó un turno largo: se le devuelve tal cual para que siga.
      messages.push({
        role: "assistant",
        content: final.content as Beta.BetaContentBlockParam[],
      });
    }
    stream = null;

    if (stopReason === "refusal") {
      throw new IaError(
        "Claude no puede ayudar con ese pedido. Probá reformularlo.",
      );
    }

    const body = assistantContent
      .filter((b): b is Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
    const files = await fileRefs(generatedFileIds(assistantContent));

    await repo.insertTurn(
      chat.id,
      {
        content: userContent,
        body: input.text,
        files: input.files.map((f) => ({ id: f.id, name: f.name })),
      },
      {
        content: assistantContent,
        body,
        files,
        model,
        effort,
        costUsd: spent.costUsd,
      },
    );
    await repo.updateChat(chat.id, {
      model,
      effort,
      containerId: container,
      containerExpiresAt: container ? containerExpiresAt : null,
    });
    await saveUsage();

    emit({
      type: "done",
      chatId: chat.id,
      title: chat.title,
      costUsd: spent.costUsd,
      files,
      budget: await getBudgetStatus(profileId).catch(() => null),
      ...(stopReason === "max_tokens"
        ? {
            note: "La respuesta se cortó por el largo o por el saldo que queda.",
          }
        : stopReason === "pause_turn"
          ? { note: "El pedido era muy largo y quedó sin terminar." }
          : {}),
    });
  } catch (error) {
    if (!(error instanceof IaError)) {
      console.error("[ia] el turno falló:", error);
    }
    // Si se cortó a mitad de una respuesta, la API igual cobra lo que llegó a
    // generar y no lo informa: se estima (entrada real + ~3 letras por token).
    const partial = stream?.currentMessage;
    if (partial) {
      spent = addUsage(
        spent,
        costOfResponse(model, {
          ...partial.usage,
          output_tokens: Math.max(
            partial.usage.output_tokens,
            Math.ceil(streamedChars / 3),
          ),
        }),
      );
    }
    await saveUsage().catch((e) =>
      console.error("[ia] no se pudo registrar el gasto:", e),
    );
    emit({
      type: "error",
      message: apiErrorMessage(error),
      budget: await getBudgetStatus(profileId).catch(() => null),
    });
  } finally {
    clearTimeout(deadline);
  }

  async function streamOnce(
    params: Beta.BetaMessageStreamParams,
  ): Promise<Beta.BetaMessage> {
    streamedChars = 0;
    const current = iaClient().beta.messages.stream(params);
    stream = current;
    current.on("text", (delta) => {
      streamedChars += delta.length;
      emit({ type: "text", delta });
    });
    current.on("streamEvent", (event) => {
      if (event.type !== "content_block_start") return;
      const text = statusFor(event.content_block as Beta.BetaContentBlock);
      if (text) emit({ type: "status", text });
    });
    return current.finalMessage();
  }

  async function saveUsage(): Promise<void> {
    if (spent.costUsd <= 0) return;
    const usage = spent;
    spent = { ...ZERO_USAGE };
    await repo.insertUsage({ profileId, chatId, model, effort, usage });
  }
}

/** Nombre de cada archivo generado (para mostrarlo y bajarlo después). */
async function fileRefs(ids: string[]): Promise<AiFileRef[]> {
  const unique = [...new Set(ids)];
  return Promise.all(
    unique.map(async (id) => {
      try {
        const meta = await iaClient().files.retrieveMetadata(id);
        return { id, name: meta.filename };
      } catch {
        return { id, name: "archivo" };
      }
    }),
  );
}

/** Borra la conversación y, sin frenar por errores, sus archivos en Anthropic. */
export async function deleteChatWithFiles(
  chatId: string,
  ownerId: string,
): Promise<boolean> {
  const chat = await repo.findChat(chatId, ownerId);
  if (!chat) return false;
  const files = await repo.listChatFiles(chatId);
  const deleted = await repo.deleteChat(chatId, ownerId);
  if (deleted && isIaConfigured()) {
    await Promise.allSettled(
      [...new Set(files.map((f) => f.id))].map((id) =>
        iaClient().files.delete(id),
      ),
    );
  }
  return deleted;
}

/** "AAAA-MM-DD" → "10/12". */
export function formatKey(key: string): string {
  const [, m, d] = key.split("-");
  return `${Number(d)}/${Number(m)}`;
}
