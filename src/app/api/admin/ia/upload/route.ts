import Anthropic, { toFile } from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { getStaffUser } from "@/core/auth/session";
import { rateLimit } from "@/core/security/rate-limit";
import {
  getBudgetStatus,
  iaClient,
  isIaConfigured,
} from "@/features/ia/service";

/**
 * Sube a Anthropic un archivo que la persona adjunta al chat y devuelve su id
 * (el mensaje después lo nombra por ese id). Vercel no deja pasar pedidos de
 * más de 4,5 MB, por eso el tope de 4 MB.
 */

export const maxDuration = 60;

const MAX_BYTES = 4 * 1024 * 1024;

export async function POST(req: Request) {
  const staff = await getStaffUser().catch(() => null);
  if (!staff) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  if (!isIaConfigured()) {
    return NextResponse.json(
      { error: "El asistente no está configurado." },
      { status: 501 },
    );
  }
  // Solo quien tiene saldo puede subir archivos a la cuenta.
  if (!(await getBudgetStatus(staff.id))) {
    return NextResponse.json(
      { error: "Todavía no tenés saldo asignado." },
      { status: 403 },
    );
  }
  const rl = await rateLimit(`ia-upload:${staff.id}`, {
    limit: 20,
    windowMs: 60_000,
  });
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Demasiados archivos seguidos. Esperá un minuto." },
      { status: 429 },
    );
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Falta el archivo." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: "El archivo pesa más de 4 MB." },
      { status: 413 },
    );
  }

  const mime = file.type || "application/octet-stream";
  const name = file.name.replace(/[\\/]/g, "_").slice(0, 200) || "archivo";
  try {
    const uploaded = await iaClient().files.upload({
      file: await toFile(file, name, { type: mime }),
    });
    return NextResponse.json({ id: uploaded.id, name, mime });
  } catch (error) {
    console.error("[ia] no se pudo subir el archivo:", error);
    const status = error instanceof Anthropic.APIError ? 502 : 500;
    return NextResponse.json(
      { error: "No se pudo subir el archivo. Probá de nuevo." },
      { status },
    );
  }
}
