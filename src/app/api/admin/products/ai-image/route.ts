import { NextResponse } from "next/server";
import { can } from "@/core/auth/permissions";
import { getStaffUser } from "@/core/auth/session";
import {
  engines,
  fail,
  generateAiImageResponse,
} from "@/features/products/ai-image/handler";

/**
 * Foto de producto con IA (panel web). La lógica vive en
 * `features/products/ai-image/handler.ts` (la comparte la app); acá solo la
 * sesión web y el permiso productos/crear.
 */
export const maxDuration = 60;

/** Sesión + permiso, igual para el GET y el POST. */
async function authorize() {
  let staff;
  try {
    staff = await getStaffUser();
  } catch {
    return {
      error: fail(
        503,
        "auth",
        "No pudimos verificar tu sesión. Probá de nuevo.",
      ),
    };
  }
  if (!staff) return { error: fail(401, "auth", "No autorizado.") };
  if (!(await can("productos", "crear"))) {
    return {
      error: fail(403, "auth", "No tenés permiso para cargar productos."),
    };
  }
  return { staff };
}

export async function GET() {
  const auth = await authorize();
  if (auth.error) return auth.error;
  const available = engines();
  return NextResponse.json({
    ok: true,
    engines: available,
    defaultEngine: available[0]?.id ?? null,
  });
}

export async function POST(req: Request) {
  const auth = await authorize();
  if (auth.error) return auth.error;
  return generateAiImageResponse(req, auth.staff);
}
