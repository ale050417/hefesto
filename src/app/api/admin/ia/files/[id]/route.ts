import { NextResponse } from "next/server";
import { getStaffUser } from "@/core/auth/session";
import { findOwnedGeneratedFile } from "@/features/ia/repository";
import { iaClient, isIaConfigured } from "@/features/ia/service";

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
  if (!isIaConfigured() || !/^file_[A-Za-z0-9]+$/.test(id)) {
    return NextResponse.json({ error: "No encontrado." }, { status: 404 });
  }
  const file = await findOwnedGeneratedFile(id, staff.id);
  if (!file) {
    return NextResponse.json({ error: "No encontrado." }, { status: 404 });
  }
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
    return NextResponse.json(
      { error: "El archivo ya no está disponible." },
      { status: 404 },
    );
  }
}
