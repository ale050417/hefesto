import { z } from "zod";
import { apiError, apiOk, withApi } from "@/core/api/respond";
import { requireApiOwner } from "@/features/ia/api";
import * as repo from "@/features/ia/repository";
import { budgetValuesSchema } from "@/features/ia/schemas";

/**
 * /api/v1/admin/ia/team/:profileId — el saldo de una persona del equipo en el
 * Asistente IA. Solo el dueño.
 *
 *  - PUT    → fija cuánto tiene por mes y qué día se renueva.
 *             Body: { "limitUsd": 50, "renewalDay": 1 } (0–1000; día 1–28).
 *  - DELETE → le saca el acceso (las conversaciones y el historial quedan).
 *
 * Los dos responden { "ok": true }.
 */
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ profileId: string }> };

export const PUT = withApi(
  "admin/ia/team/save",
  async (request: Request, ctx: Ctx) => {
    const auth = await requireApiOwner(request);
    if ("response" in auth) return auth.response;
    const id = z.uuid().safeParse((await ctx.params).profileId);
    const parsed = budgetValuesSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!id.success || !parsed.success) {
      return apiError(
        "invalid",
        "Revisá el saldo (0 a 1000) y el día de renovación (1 a 28).",
      );
    }
    await repo.upsertBudget(id.data, parsed.data);
    return apiOk({ ok: true });
  },
);

export const DELETE = withApi(
  "admin/ia/team/remove",
  async (request: Request, ctx: Ctx) => {
    const auth = await requireApiOwner(request);
    if ("response" in auth) return auth.response;
    const id = z.uuid().safeParse((await ctx.params).profileId);
    if (!id.success) return apiError("invalid", "Persona inválida.");
    await repo.deleteBudget(id.data);
    return apiOk({ ok: true });
  },
);
