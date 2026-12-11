import { apiError, apiOk, withApi } from "@/core/api/respond";
import { requireApiOwner } from "@/features/ia/api";
import * as repo from "@/features/ia/repository";
import { apiTotalSchema } from "@/features/ia/schemas";

/**
 * PUT /api/v1/admin/ia/api-total — el total de API que el dueño tiene por mes
 * y qué día se le renueva. Solo el dueño.
 * Body: { "totalUsd": 100, "renewalDay": 1 }. Responde { "ok": true }.
 */
export const dynamic = "force-dynamic";

export const PUT = withApi("admin/ia/api-total", async (request: Request) => {
  const auth = await requireApiOwner(request);
  if ("response" in auth) return auth.response;
  const parsed = apiTotalSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return apiError(
      "invalid",
      "Revisá el total (en dólares) y el día de renovación (1 a 28).",
    );
  }
  await repo.saveApiTotal(parsed.data);
  return apiOk({ ok: true });
});
