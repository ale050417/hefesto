import {
  DEFAULT_EFFORT,
  DEFAULT_MODEL,
  IA_EFFORT_IDS,
  IA_MODEL_IDS,
  type IaEffort,
  type IaModel,
} from "./pricing";

/**
 * Cómo se muestran las conversaciones del asistente IA. Módulo puro: lo usan
 * la página del panel, la API de la app y los tests.
 */

export type FileRefView = { id: string; name: string };

/** Un mensaje como lo ven el panel web y la app. */
export type IaMessageView = {
  role: "user" | "assistant";
  body: string;
  files: FileRefView[];
  /** null en los mensajes de la persona. */
  costUsd: number | null;
  model: string | null;
  effort: string | null;
};

export function toMessageView(m: {
  role: string;
  body: string;
  files: FileRefView[];
  costUsd: string | number | null;
  model: string | null;
  effort: string | null;
}): IaMessageView {
  return {
    role: m.role === "assistant" ? "assistant" : "user",
    body: m.body,
    files: m.files.map((f) => ({ id: f.id, name: f.name })),
    costUsd: m.costUsd === null ? null : Number(m.costUsd),
    model: m.model,
    effort: m.effort,
  };
}

/**
 * Modelo y esfuerzo con los que sigue una conversación: los últimos que usó,
 * si siguen existiendo; si no (conversación nueva o modelo retirado), los de
 * siempre.
 */
export function chatSettings(
  chat: { model: string; effort: string } | null | undefined,
): { model: IaModel; effort: IaEffort } {
  return {
    model: IA_MODEL_IDS.includes(chat?.model as IaModel)
      ? (chat!.model as IaModel)
      : DEFAULT_MODEL,
    effort: IA_EFFORT_IDS.includes(chat?.effort as IaEffort)
      ? (chat!.effort as IaEffort)
      : DEFAULT_EFFORT,
  };
}

/**
 * Código de error de la API de la app para un rechazo del asistente (que
 * nace con el estado HTTP que usa el panel web).
 */
export function iaErrorCode(
  status: number,
):
  | "invalid"
  | "forbidden"
  | "not_found"
  | "rate_limited"
  | "unavailable"
  | "internal" {
  if (status === 400 || status === 413 || status === 422) return "invalid";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status === 501 || status === 502 || status === 503) return "unavailable";
  return "internal";
}
