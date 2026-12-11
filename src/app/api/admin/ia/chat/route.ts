import { NextResponse } from "next/server";
import { getStaffUser } from "@/core/auth/session";
import { prepareTurn, streamTurn } from "@/features/ia/http";

/**
 * Chat del asistente IA con saldo (pedido de Ale, 2026-12-05). Responde en
 * streaming: una línea JSON por evento (texto, estado, fin o error). La app
 * usa el mismo trabajo por `/api/v1/admin/ia/chat`.
 */

// Las respuestas con esfuerzo alto o con archivos tardan minutos.
export const maxDuration = 300;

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
  const turn = await prepareTurn(staff.id, await req.json().catch(() => null));
  if (!turn.ok) {
    return NextResponse.json({ error: turn.message }, { status: turn.status });
  }
  return streamTurn(staff.id, turn.data);
}
