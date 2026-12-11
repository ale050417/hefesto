import { apiOk, requireApiStaff, withApi } from "@/core/api/respond";
import { isAdminForUser } from "@/core/auth/permissions";
import {
  DEFAULT_EFFORT,
  DEFAULT_MODEL,
  IA_EFFORTS,
  IA_MODELS,
} from "@/features/ia/pricing";
import * as repo from "@/features/ia/repository";
import {
  IA_MAX_FILE_BYTES,
  IA_MAX_FILES,
  IA_MAX_TEXT,
} from "@/features/ia/schemas";
import { getBudgetStatus, isIaConfigured } from "@/features/ia/service";

/**
 * GET /api/v1/admin/ia — el Asistente IA de quien consulta (pedido de
 * Agustín, 2026-12-11: tenerlo también en la app). Cualquier cuenta del
 * equipo; sin saldo asignado, `budget` es null y no se puede escribir.
 *
 *   {
 *     "configured": true,         // false = falta la key en el servidor
 *     "isOwner": false,           // true = puede ver /admin/ia/team
 *     "budget": {                 // o null (sin saldo asignado)
 *       "limitUsd": 50, "topupUsd": 0, "spentUsd": 12.4, "availableUsd": 37.6,
 *       "periodStart": "2026-12-01", "renewsOn": "2027-01-01"
 *     },
 *     "models": [{ "id": "claude-sonnet-5-5", "label": "Sonnet 5.5", "hint": "…" }],
 *     "efforts": [{ "id": "medium", "label": "Medio" }],
 *     "defaults": { "model": "claude-sonnet-5-5", "effort": "medium" },
 *     "limits": { "fileBytes": 4194304, "files": 5, "text": 60000 },
 *     "chats": [{ "id": "uuid", "title": "…", "updatedAt": "ISO" }]   // más nuevas primero
 *   }
 */
export const dynamic = "force-dynamic";

export const GET = withApi("admin/ia", async (request: Request) => {
  const auth = await requireApiStaff(request);
  if ("response" in auth) return auth.response;
  const [budget, chats, isOwner] = await Promise.all([
    getBudgetStatus(auth.user.id),
    repo.listChats(auth.user.id),
    isAdminForUser(auth.user),
  ]);
  return apiOk({
    configured: isIaConfigured(),
    isOwner,
    budget,
    models: IA_MODELS,
    efforts: IA_EFFORTS,
    defaults: { model: DEFAULT_MODEL, effort: DEFAULT_EFFORT },
    limits: {
      fileBytes: IA_MAX_FILE_BYTES,
      files: IA_MAX_FILES,
      text: IA_MAX_TEXT,
    },
    chats: chats.map((c) => ({
      id: c.id,
      title: c.title,
      updatedAt: c.updatedAt.toISOString(),
    })),
  });
});
