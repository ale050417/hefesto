import { NextResponse } from "next/server";
import { getStaffUser } from "@/core/auth/session";
import { downloadGeneratedFile } from "@/features/ia/http";

/**
 * Baja un archivo que generó Claude. Solo si está en una conversación de quien
 * lo pide: el id solo no alcanza.
 */

export const maxDuration = 60;

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const staff = await getStaffUser().catch(() => null);
  if (!staff) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  const res = await downloadGeneratedFile(id, staff.id);
  if (res instanceof Response) return res;
  return NextResponse.json({ error: res.message }, { status: res.status });
}
