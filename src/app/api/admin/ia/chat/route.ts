import { after, NextResponse } from "next/server";
import { z } from "zod";
import { getStaffUser } from "@/core/auth/session";
import { rateLimit } from "@/core/security/rate-limit";
import { IA_EFFORT_IDS, IA_MODEL_IDS } from "@/features/ia/pricing";
import { isIaConfigured, runTurn, type TurnEvent } from "@/features/ia/service";

/**
 * Chat del asistente IA con saldo (pedido de Ale, 2026-12-05). Responde en
 * streaming: una línea JSON por evento (texto, estado, fin o error).
 */

// Las respuestas con esfuerzo alto o con archivos tardan minutos.
export const maxDuration = 300;

const bodySchema = z.object({
  chatId: z.uuid().nullable(),
  text: z.string().max(60_000),
  model: z.enum(IA_MODEL_IDS),
  effort: z.enum(IA_EFFORT_IDS),
  files: z
    .array(
      z.object({
        id: z.string().regex(/^file_[A-Za-z0-9]+$/),
        name: z.string().min(1).max(200),
        mime: z.string().min(1).max(120),
      }),
    )
    .max(5),
});

export async function POST(req: Request) {
  let staff;
  try {
    staff = await getStaffUser();
  } catch {
    return NextResponse.json(
      { error: "No pudimos verificar tu sesión. Probá de nuevo." },
      { status: 503 },
    );
  }
  if (!staff) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (!isIaConfigured()) {
    return NextResponse.json(
      {
        error:
          "El asistente no está configurado: falta ANTHROPIC_OPERATOR_API_KEY en Vercel.",
      },
      { status: 501 },
    );
  }
  const rl = await rateLimit(`ia:${staff.id}`, { limit: 20, windowMs: 60_000 });
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Demasiados mensajes seguidos. Esperá un minuto." },
      { status: 429 },
    );
  }
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (
    !parsed.success ||
    (parsed.data.text.trim() === "" && parsed.data.files.length === 0)
  ) {
    return NextResponse.json({ error: "Mensaje inválido." }, { status: 400 });
  }

  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let open = true;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel() {
      // La persona cerró la pestaña: el turno sigue hasta guardar y cobrar.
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

  const work = runTurn(
    { profileId: staff.id, ...parsed.data, text: parsed.data.text.trim() },
    emit,
  ).finally(() => {
    if (!open) return;
    try {
      controller.close();
    } catch {
      /* ya estaba cerrado */
    }
  });
  // Mantiene viva la función hasta que el turno termine de guardarse, aunque
  // el navegador se haya ido.
  after(() => work);

  return new Response(body, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
