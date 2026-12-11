import { apiOk, withApi } from "@/core/api/respond";
import { requireApiOwner } from "@/features/ia/api";
import { loadApiTotal, loadStaffBudgets } from "@/features/ia/team";

/**
 * GET /api/v1/admin/ia/team — saldos del equipo en el Asistente IA. Solo el
 * dueño (lo mismo que ve abajo del chat en el panel web).
 *
 *   {
 *     "staff": [
 *       { "id": "uuid", "name": "Agustín", "renewalDay": 1,
 *         "status": { "limitUsd": 50, "topupUsd": 0, "spentUsd": 12.4,
 *                     "availableUsd": 37.6, "periodStart": "2026-12-01",
 *                     "renewsOn": "2027-01-01" } },
 *       { "id": "uuid", "name": "Antonella", "status": null }   // sin saldo asignado
 *     ],
 *     "api": { "totalUsd": 100, "renewalDay": 1, "spentUsd": 12.4,
 *              "byPerson": [{ "name": "Agustín", "spentUsd": 12.4 }],
 *              "renewsOn": "2027-01-01" }
 *   }
 */
export const dynamic = "force-dynamic";

export const GET = withApi("admin/ia/team", async (request: Request) => {
  const auth = await requireApiOwner(request);
  if ("response" in auth) return auth.response;
  const [staff, api] = await Promise.all([loadStaffBudgets(), loadApiTotal()]);
  return apiOk({ staff, api });
});
