import Anthropic, { toFile } from "@anthropic-ai/sdk";
import { after } from "next/server";
import { rateLimit } from "@/core/security/rate-limit";
import { findOwnedGeneratedFile } from "./repository";
import {
  IA_FILE_ID,
  IA_MAX_FILE_BYTES,
  turnSchema,
  type TurnInput,
} from "./schemas";
import {
  getBudgetStatus,
  iaClient,
  isIaConfigured,
  runTurn,
  type TurnEvent,
  type UploadedFile,
} from "./service";

/**
 * Lo que hacen por igual las rutas del asistente IA del panel web
 * (`/api/admin/ia/*`, sesión por cookies) y las de la app
 * (`/api/v1/admin/ia/*`, token): cada ruta resuelve quién es la persona y le
 * da forma al error; el trabajo es este.
 */

/** Un rechazo, con el estado HTTP que le corresponde. */
export type IaRejection = { ok: false; status: number; message: string };
const reject = (status: number, message: string): IaRejection => ({
  ok: false,
  status,
  message,
});

export const IA_NOT_CONFIGURED =
  "El asistente no está configurado: falta ANTHROPIC_OPERATOR_API_KEY en Vercel.";

/** Valida un mensaje para el chat (configuración, frecuencia y forma). */
export async function prepareTurn(
  profileId: string,
  raw: unknown,
): Promise<{ ok: true; data: TurnInput } | IaRejection> {
  if (!isIaConfigured()) return reject(501, IA_NOT_CONFIGURED);
  const rl = await rateLimit(`ia:${profileId}`, {
    limit: 20,
    windowMs: 60_000,
  });
  if (!rl.ok) {
    return reject(429, "Demasiados mensajes seguidos. Esperá un minuto.");
  }
  const parsed = turnSchema.safeParse(raw);
  if (
    !parsed.success ||
    (parsed.data.text.trim() === "" && parsed.data.files.length === 0)
  ) {
    return reject(400, "Mensaje inválido.");
  }
  return { ok: true, data: { ...parsed.data, text: parsed.data.text.trim() } };
}

/**
 * Corre el turno y lo devuelve en streaming: una línea JSON por evento
 * (texto, estado, fin o error). Si la persona se va, el turno sigue hasta
 * guardarse y cobrarse.
 */
export function streamTurn(profileId: string, data: TurnInput): Response {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let open = true;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel() {
      // La persona cerró la pestaña o la app: el turno sigue hasta guardar y cobrar.
      open = false;
    },
  });
  const emit = (event: TurnEvent) => {
    if (!open) return;
    try {
      controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
    } catch {
      open = false;
    }
  };

  const work = runTurn({ profileId, ...data }, emit).finally(() => {
    if (!open) return;
    try {
      controller.close();
    } catch {
      /* ya estaba cerrado */
    }
  });
  // Mantiene viva la función hasta que el turno termine de guardarse, aunque
  // quien lo pidió se haya ido.
  after(() => work);

  return new Response(body, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store, no-transform",
      "x-accel-buffering": "no",
    },
  });
}

/**
 * Sube a Anthropic un archivo que la persona adjunta al chat y devuelve su id
 * (el mensaje después lo nombra por ese id).
 */
export async function uploadChatFile(
  profileId: string,
  request: Request,
): Promise<{ ok: true; file: UploadedFile } | IaRejection> {
  if (!isIaConfigured()) {
    return reject(501, "El asistente no está configurado.");
  }
  // Solo quien tiene saldo puede subir archivos a la cuenta.
  if (!(await getBudgetStatus(profileId))) {
    return reject(403, "Todavía no tenés saldo asignado.");
  }
  const rl = await rateLimit(`ia-upload:${profileId}`, {
    limit: 20,
    windowMs: 60_000,
  });
  if (!rl.ok) {
    return reject(429, "Demasiados archivos seguidos. Esperá un minuto.");
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return reject(400, "Falta el archivo.");
  }
  if (file.size > IA_MAX_FILE_BYTES) {
    return reject(413, "El archivo pesa más de 4 MB.");
  }

  const mime = file.type || "application/octet-stream";
  const name = file.name.replace(/[\\/]/g, "_").slice(0, 200) || "archivo";
  try {
    const uploaded = await iaClient().files.upload({
      file: await toFile(file, name, { type: mime }),
    });
    return { ok: true, file: { id: uploaded.id, name, mime } };
  } catch (error) {
    console.error("[ia] no se pudo subir el archivo:", error);
    return reject(
      error instanceof Anthropic.APIError ? 502 : 500,
      "No se pudo subir el archivo. Probá de nuevo.",
    );
  }
}

/**
 * Un archivo que generó Claude, listo para bajar. Solo si está en una
 * conversación de quien lo pide: el id solo no alcanza.
 */
export async function downloadGeneratedFile(
  id: string,
  ownerId: string,
): Promise<Response | IaRejection> {
  if (!isIaConfigured() || !IA_FILE_ID.test(id)) {
    return reject(404, "No encontrado.");
  }
  const file = await findOwnedGeneratedFile(id, ownerId);
  if (!file) return reject(404, "No encontrado.");
  try {
    const res = await iaClient().files.download(id);
    const name = file.name.replace(/[\r\n"]/g, "_");
    return new Response(res.body, {
      headers: {
        "content-type": "application/octet-stream",
        "content-disposition": `attachment; filename="${encodeURIComponent(name)}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    console.error("[ia] no se pudo bajar el archivo:", error);
    return reject(404, "El archivo ya no está disponible.");
  }
}
