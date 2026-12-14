import { randomUUID } from "node:crypto";
import { NotFoundError, ValidationError } from "@/core/errors";
import {
  createUploadUrl,
  deleteObject,
  objectSize,
  publicObjectUrl,
  storeImage,
  uploadObject,
} from "@/core/storage";
import { notifyAdmins } from "@/features/notifications/service";
import * as repo from "./repository";
import {
  CHAT_AUDIO_MIME,
  MAX_CHAT_AUDIO_BYTES,
  MAX_CHAT_BODY,
  MAX_CHAT_VIDEO_BYTES,
  chatAudioExt,
  chatVideoExt,
} from "./schemas";

/**
 * Chat en vivo dentro de cada consulta (pedido de Ale, 2026-11-25): la
 * vendedora carga la consulta del cliente y ahí mismo conversa con el operador
 * (texto, fotos y audios) hasta dejar todo definido. Después el operador modela, saca
 * el precio y crea la cotización (ver flow.ts).
 *
 * Lo comparten el panel web (actions.ts) y la API de la app. La autorización
 * (ver consultas + poder cargarlas o responderlas) la valida cada caller.
 */

// Mismo bucket público que las fotos de la consulta, en su carpeta.
const BUCKET = "products";
const PAGE = "/admin/consultas";

export type ChatActor = { id: string; name: string | null };

/** Un mensaje como lo ven la web y la app. */
export type ChatMessageView = {
  id: string;
  author: string;
  /** Lo escribió quien está mirando. */
  mine: boolean;
  body: string;
  image: string | null;
  /** Audio grabado en el chat (sugerencia de Agustín, 2026-12-10). */
  audio: string | null;
  /** Video corto (sugerencia de Agustín, 2026-12-12). */
  video: string | null;
  createdAt: string;
};

/** Audio que llega de la web o de la app, todavía sin validar. */
export type ChatAudioInput = { bytes: Buffer; type: string };

/**
 * Lee el audio de un formulario (campo `audio`). null = no vino ninguno;
 * `error` = vino algo que no se puede guardar.
 */
export async function readChatAudio(
  value: FormDataEntryValue | null,
): Promise<ChatAudioInput | null | { error: string }> {
  if (!(value instanceof File) || value.size === 0) return null;
  if (!chatAudioExt(value.type)) {
    return { error: "Ese archivo no es un audio que se pueda enviar." };
  }
  if (value.size > MAX_CHAT_AUDIO_BYTES) {
    return {
      error: "El audio es muy largo (más de 4 MB). Grabá uno más corto.",
    };
  }
  return { bytes: Buffer.from(await value.arrayBuffer()), type: value.type };
}

export function toChatMessageView(
  row: repo.InquiryMessage,
  viewerId: string | null,
): ChatMessageView {
  return {
    id: row.id,
    author: row.authorName ?? "Alguien del equipo",
    mine: viewerId != null && row.authorId === viewerId,
    body: row.body,
    image: row.image,
    audio: row.audio ?? null,
    video: row.video ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Mensajes de la conversación (con `after`, solo los nuevos desde esa fecha).
 * Leerlos la marca como leída para quien mira.
 */
export async function getChat(
  inquiryId: string,
  viewer: ChatActor,
  after?: Date | null,
): Promise<ChatMessageView[]> {
  const rows = await repo.listInquiryMessages(inquiryId, after);
  // Sin mensajes nuevos no hace falta tocar la marca de lectura.
  if (!after || rows.length > 0) {
    await repo.markInquiryRead(inquiryId, viewer.id);
  }
  return rows.map((r) => toChatMessageView(r, viewer.id));
}

/** Texto corto del aviso: lo que se escribió, o que mandó una foto o un audio. */
export function chatPreview(
  body: string,
  hasImage: boolean,
  hasAudio = false,
  hasVideo = false,
): string {
  const text = body.replace(/\s+/g, " ").trim();
  const mark = hasVideo ? "🎥" : hasAudio ? "🎤" : hasImage ? "📷" : "";
  if (!text) {
    return hasVideo
      ? "🎥 Video"
      : hasAudio
        ? "🎤 Audio"
        : hasImage
          ? "📷 Foto"
          : "";
  }
  const short = text.length > 90 ? `${text.slice(0, 89)}…` : text;
  return mark ? `${mark} ${short}` : short;
}

/** Carpeta de los archivos del chat de una consulta. */
const chatFolder = (inquiryId: string) => `consultas/${inquiryId}/chat/`;

/**
 * Prepara la subida directa de un video del chat: devuelve la URL firmada y
 * la ruta que después se manda con el mensaje (`videoPath`).
 */
export async function prepareChatVideoUpload(
  inquiryId: string,
  type: string,
  size: number,
): Promise<{ path: string; signedUrl: string; token: string }> {
  const ext = chatVideoExt(type);
  if (!ext) {
    throw new ValidationError("Ese archivo no es un video (MP4, MOV o WebM).");
  }
  if (size > MAX_CHAT_VIDEO_BYTES) {
    throw new ValidationError(
      "El video pesa más de 50 MB. Mandá uno más corto (hasta 30 segundos).",
    );
  }
  if (!(await repo.findInquiryById(inquiryId))) {
    throw new NotFoundError("La consulta ya no existe.");
  }
  return createUploadUrl(
    BUCKET,
    `${chatFolder(inquiryId)}${randomUUID()}.${ext}`,
  );
}

/** Revisa el video ya subido y devuelve su URL pública (o lo borra). */
async function acceptChatVideo(
  inquiryId: string,
  path: string,
): Promise<string> {
  const ok =
    path.startsWith(chatFolder(inquiryId)) &&
    /^[0-9a-f-]{36}\.(mp4|mov|webm|3gp)$/.test(
      path.slice(chatFolder(inquiryId).length),
    );
  if (!ok) throw new ValidationError("Video inválido.");
  const size = await objectSize(BUCKET, path);
  if (size == null) {
    throw new ValidationError("El video no terminó de subir. Probá de nuevo.");
  }
  if (size > MAX_CHAT_VIDEO_BYTES) {
    await deleteObject(BUCKET, path).catch(() => undefined);
    throw new ValidationError("El video pesa más de 50 MB.");
  }
  return publicObjectUrl(BUCKET, path);
}

/**
 * Manda un mensaje: texto, una foto, un audio o una mezcla. Le avisa al resto del
 * equipo que ve consultas (campana + push), no a quien lo mandó.
 */
export async function postChatMessage(
  inquiryId: string,
  input: {
    body: string;
    image?: Buffer | null;
    audio?: ChatAudioInput | null;
    /** Ruta del video ya subido con `prepareChatVideoUpload`. */
    videoPath?: string | null;
  },
  actor: ChatActor,
): Promise<ChatMessageView> {
  const body = input.body.trim();
  if (!body && !input.image && !input.audio && !input.videoPath) {
    throw new ValidationError(
      "Escribí un mensaje, adjuntá una foto o grabá un audio.",
    );
  }
  const audioExt = input.audio ? chatAudioExt(input.audio.type) : null;
  if (input.audio && !audioExt) {
    throw new ValidationError(
      "Ese archivo no es un audio que se pueda enviar.",
    );
  }
  if (input.audio && input.audio.bytes.length > MAX_CHAT_AUDIO_BYTES) {
    throw new ValidationError(
      "El audio es muy largo (más de 4 MB). Grabá uno más corto.",
    );
  }
  if (body.length > MAX_CHAT_BODY) {
    throw new ValidationError(`Máximo ${MAX_CHAT_BODY} caracteres.`);
  }
  const inquiry = await repo.findInquiryById(inquiryId);
  if (!inquiry) throw new NotFoundError("La consulta ya no existe.");

  // El video ya está en el bucket: se revisa antes de guardar el mensaje.
  const video = input.videoPath
    ? await acceptChatVideo(inquiryId, input.videoPath)
    : null;
  let image: string | null = null;
  let audio: string | null = null;
  let storedPath: string | null = null;
  let audioPath: string | null = null;
  const dropStored = async () => {
    for (const path of [storedPath, audioPath, input.videoPath ?? null]) {
      if (path) await deleteObject(BUCKET, path).catch(() => undefined);
    }
  };
  if (input.image) {
    const stored = await storeImage(
      BUCKET,
      `consultas/${inquiryId}/chat/${randomUUID()}`,
      input.image,
    );
    image = stored.url;
    storedPath = stored.path;
  }
  if (input.audio && audioExt) {
    audioPath = `consultas/${inquiryId}/chat/${randomUUID()}.${audioExt}`;
    try {
      audio = await uploadObject(
        BUCKET,
        audioPath,
        input.audio.bytes,
        CHAT_AUDIO_MIME[audioExt]!,
      );
    } catch (err) {
      audioPath = null;
      await dropStored();
      throw err;
    }
  }
  let row: repo.InquiryMessage;
  try {
    row = await repo.insertInquiryMessage({
      inquiryId,
      authorId: actor.id,
      authorName: actor.name,
      body,
      image,
      audio,
      video,
    });
  } catch (err) {
    // Que nada quede huérfano en el bucket si el mensaje no se guardó.
    await dropStored();
    throw err;
  }
  // Quien escribe ya leyó todo lo anterior.
  await repo.markInquiryRead(inquiryId, actor.id).catch(() => undefined);
  await notifyAdmins({
    kind: "inquiry_message",
    title: `${actor.name ?? "Mensaje"} · ${inquiry.title}`,
    body: `${chatPreview(body, !!image, !!audio, !!video)} — ${inquiry.customerName}`,
    link: PAGE,
    actorId: actor.id,
  }).catch(() => undefined);
  return toChatMessageView(row, actor.id);
}
