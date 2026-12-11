import { z } from "zod";
import { apiError, apiOk, withApi } from "@/core/api/respond";
import { requireApiOwner } from "@/features/ia/api";
import { topupAmountSchema } from "@/features/ia/schemas";
import { TOPUP_NEEDS_BUDGET, topupStaffBudget } from "@/features/ia/team";

/**
 * POST /api/v1/admin/ia/team/:profileId/topup — suma saldo extra para lo que
 * queda del mes en curso. Solo el dueño. Body: { "amountUsd": 10 } (hasta
 * 1000). Responde { "ok": true }; si la persona todavía no tiene un saldo
 * mensual, `not_found` con la explicación.
 */
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ profileId: string }> };

export const POST = withApi(
  "admin/ia/team/topup",
  async (request: Request, ctx: Ctx) => {
    const auth = await requireApiOwner(request);
    if ("response" in auth) return auth.response;
    const id = z.uuid().safeParse((await ctx.params).profileId);
    const parsed = topupAmountSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!id.success || !parsed.success) {
      return apiError("invalid", "Poné cuánto querés recargar (hasta 1000).");
    }
    const added = await topupStaffBudget(id.data, parsed.data.amountUsd);
    if (!added) return apiError("not_found", TOPUP_NEEDS_BUDGET);
    return apiOk({ ok: true });
  },
);
