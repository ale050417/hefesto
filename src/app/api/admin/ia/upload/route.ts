import { NextResponse } from "next/server";
import { getStaffUser } from "@/core/auth/session";
import { uploadChatFile } from "@/features/ia/http";

/**
 * Sube a Anthropic un archivo que la persona adjunta al chat y devuelve su id
 * (el mensaje después lo nombra por ese id). Vercel no deja pasar pedidos de
 * más de 4,5 MB, por eso el tope de 4 MB.
 */

export const maxDuration = 60;

export async function POST(req: Request) {
  const staff = await getStaffUser().catch(() => null);
  if (!staff) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const res = await uploadChatFile(staff.id, req);
  if (!res.ok) {
    return NextResponse.json({ error: res.message }, { status: res.status });
  }
  return NextResponse.json(res.file);
}
