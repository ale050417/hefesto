"use server";

import { z } from "zod";
import { getCurrentUser } from "@/core/auth/session";
import { can } from "@/core/auth/permissions";
import { type ActionResult, toActionError } from "@/core/errors";
import {
  getChat,
  postChatMessage,
  prepareChatVideoUpload,
  readChatAudio,
  type ChatMessageView,
} from "./chat";
import * as flow from "./flow";
import {
  chatMessageSchema,
  inquiryAnswerSchema,
  inquiryCreateSchema,
  inquiryStatusSchema,
} from "./schemas";

const NOT_STAFF = {
  ok: false as const,
  error: { code: "UNAUTHORIZED", message: "No autorizado" },
};

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 8 * 1024 * 1024;
const idSchema = z.uuid();

function invalid(message: string, fields?: Record<string, string>) {
  return {
    ok: false as const,
    error: { code: "VALIDATION", message, ...(fields ? { fields } : {}) },
  };
}

function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".") || "_";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

async function currentActor(): Promise<flow.Actor | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  return { id: user.id, name: user.profile?.fullName ?? user.email ?? null };
}

/** Carga una consulta (las fotos se suben después, de a una). */
export async function createInquiryAction(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  if (!(await can("consultas", "crear"))) return NOT_STAFF;
  const actor = await currentActor();
  if (!actor) return NOT_STAFF;
  const parsed = inquiryCreateSchema.safeParse(input);
  if (!parsed.success) {
    return invalid("Revisá los datos.", fieldErrors(parsed.error));
  }
  try {
    const row = await flow.createInquiry(parsed.data, actor);
    return { ok: true, data: { id: row.id } };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/** Sube UNA foto de referencia (FormData: inquiryId + file). */
export async function uploadInquiryImageAction(
  formData: FormData,
): Promise<ActionResult> {
  if (!(await can("consultas", "crear"))) return NOT_STAFF;
  const actor = await currentActor();
  if (!actor) return NOT_STAFF;
  const id = idSchema.safeParse(formData.get("inquiryId"));
  const file = formData.get("file");
  if (!id.success || !(file instanceof File)) return invalid("Falta la foto.");
  if (!ALLOWED_TYPES.includes(file.type)) {
    return invalid("Formato no permitido (JPG, PNG o WebP)");
  }
  if (file.size > MAX_BYTES) return invalid("El archivo supera los 8 MB");
  try {
    await flow.addInquiryImage(
      id.data,
      Buffer.from(await file.arrayBuffer()),
      actor,
      await can("consultas", "editar"),
    );
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/**
 * Sube UN adjunto que no es foto (audio, video corto, PDF). FormData:
 * inquiryId + file. Lo puede sumar quien carga consultas o quien las responde.
 */
export async function uploadInquiryFileAction(
  formData: FormData,
): Promise<ActionResult> {
  const canCreate = await can("consultas", "crear");
  const canEdit = await can("consultas", "editar");
  if (!canCreate && !canEdit) return NOT_STAFF;
  const actor = await currentActor();
  if (!actor) return NOT_STAFF;
  const id = idSchema.safeParse(formData.get("inquiryId"));
  const file = formData.get("file");
  if (!id.success || !(file instanceof File)) {
    return invalid("Falta el archivo.");
  }
  try {
    await flow.addInquiryFile(
      id.data,
      {
        bytes: Buffer.from(await file.arrayBuffer()),
        name: file.name,
        type: file.type,
      },
      actor,
      canEdit,
    );
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/** Respuesta del operador (precio + datos → mensaje para el cliente). */
export async function answerInquiryAction(
  id: string,
  input: unknown,
): Promise<ActionResult> {
  if (!(await can("consultas", "editar"))) return NOT_STAFF;
  const actor = await currentActor();
  if (!actor) return NOT_STAFF;
  const parsedId = idSchema.safeParse(id);
  const parsed = inquiryAnswerSchema.safeParse(input);
  if (!parsedId.success) return invalid("Consulta inválida.");
  if (!parsed.success) {
    return invalid("Revisá los datos.", fieldErrors(parsed.error));
  }
  try {
    await flow.answerInquiry(parsedId.data, parsed.data, actor);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/** Confirmar / no se hizo / reabrir (quien carga las consultas). */
export async function changeInquiryStatusAction(
  id: string,
  to: unknown,
  paymentMethod?: unknown,
): Promise<ActionResult> {
  if (!(await can("consultas", "crear"))) return NOT_STAFF;
  const actor = await currentActor();
  if (!actor) return NOT_STAFF;
  const parsedId = idSchema.safeParse(id);
  const parsed = inquiryStatusSchema.safeParse({
    to,
    ...(paymentMethod ? { paymentMethod } : {}),
  });
  if (!parsedId.success || !parsed.success) return invalid("Estado inválido.");
  try {
    await flow.changeInquiryStatus(
      parsedId.data,
      parsed.data.to,
      actor,
      parsed.data.paymentMethod,
    );
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

export async function deleteInquiryAction(id: string): Promise<ActionResult> {
  // "ver" alcanza para entrar: el flujo decide si puede borrar ESTA consulta.
  if (!(await can("consultas", "ver"))) return NOT_STAFF;
  const actor = await currentActor();
  if (!actor) return NOT_STAFF;
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return invalid("Consulta inválida.");
  try {
    await flow.deleteInquiry(
      parsedId.data,
      actor,
      await can("consultas", "eliminar"),
    );
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/* ---------- Chat de la consulta (2026-11-25) ---------- */

/** Puede chatear quien carga consultas o quien las responde. */
async function chatActor(): Promise<flow.Actor | null> {
  const [create, edit] = await Promise.all([
    can("consultas", "crear"),
    can("consultas", "editar"),
  ]);
  if (!create && !edit) return null;
  return currentActor();
}

/**
 * Mensajes de la conversación; con `after` (fecha ISO del último que ya se
 * tiene), solo los nuevos. Leerlos la marca como leída.
 */
export async function getInquiryChatAction(
  id: string,
  after?: string | null,
): Promise<ActionResult<ChatMessageView[]>> {
  const actor = await chatActor();
  if (!actor) return NOT_STAFF;
  const parsedId = idSchema.safeParse(id);
  if (!parsedId.success) return invalid("Consulta inválida.");
  const since = after ? new Date(after) : null;
  try {
    const data = await getChat(
      parsedId.data,
      actor,
      since && !Number.isNaN(since.getTime()) ? since : null,
    );
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/**
 * Prepara la subida directa de un video del chat (hasta 30 s): el navegador
 * lo sube al bucket con la URL firmada y después manda el mensaje con
 * `videoPath`.
 */
export async function prepareChatVideoUploadAction(
  inquiryId: unknown,
  type: unknown,
  size: unknown,
): Promise<ActionResult<{ path: string; signedUrl: string; token: string }>> {
  const actor = await chatActor();
  if (!actor) return NOT_STAFF;
  const id = idSchema.safeParse(inquiryId);
  if (!id.success) return invalid("Consulta inválida.");
  if (typeof type !== "string" || typeof size !== "number") {
    return invalid("Video inválido.");
  }
  try {
    return {
      ok: true,
      data: await prepareChatVideoUpload(id.data, type, size),
    };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/**
 * Manda un mensaje (FormData: inquiryId, body y, opcionales, file = una foto
 * y audio = un audio grabado).
 */
export async function sendInquiryMessageAction(
  formData: FormData,
): Promise<ActionResult<ChatMessageView>> {
  const actor = await chatActor();
  if (!actor) return NOT_STAFF;
  const id = idSchema.safeParse(formData.get("inquiryId"));
  if (!id.success) return invalid("Consulta inválida.");
  const body = chatMessageSchema.safeParse({
    body: String(formData.get("body") ?? ""),
  });
  if (!body.success) {
    return invalid(body.error.issues[0]?.message ?? "Revisá el mensaje.");
  }
  const file = formData.get("file");
  let image: Buffer | null = null;
  if (file instanceof File && file.size > 0) {
    if (!ALLOWED_TYPES.includes(file.type)) {
      return invalid("Formato no permitido (JPG, PNG o WebP)");
    }
    if (file.size > MAX_BYTES) return invalid("La foto supera los 8 MB");
    image = Buffer.from(await file.arrayBuffer());
  }
  const audio = await readChatAudio(formData.get("audio"));
  if (audio && "error" in audio) return invalid(audio.error);
  const vp = formData.get("videoPath");
  const videoPath = typeof vp === "string" && vp ? vp : null;
  try {
    const data = await postChatMessage(
      id.data,
      { body: body.data.body, image, audio, videoPath },
      actor,
    );
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}
