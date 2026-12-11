import type { NextResponse } from "next/server";
import { apiError, requireApiStaff } from "@/core/api/respond";
import type { ApiUser } from "@/core/auth/api-auth";
import { isAdminForUser } from "@/core/auth/permissions";
import type { IaRejection } from "./http";
import { iaErrorCode } from "./views";

/** Apoyo de las rutas `/api/v1/admin/ia/*` (la app). */

/** Un rechazo del asistente con el contrato de errores de la app. */
export function iaApiError(rejection: IaRejection): NextResponse {
  return apiError(iaErrorCode(rejection.status), rejection.message);
}

/** Exige al dueño (los saldos del equipo los maneja solo él). */
export async function requireApiOwner(
  request: Request,
): Promise<{ user: ApiUser } | { response: NextResponse }> {
  const auth = await requireApiStaff(request);
  if ("response" in auth) return auth;
  if (!(await isAdminForUser(auth.user))) {
    return {
      response: apiError("forbidden", "No tenés permiso para hacer esto."),
    };
  }
  return auth;
}
