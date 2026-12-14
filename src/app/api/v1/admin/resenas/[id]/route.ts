import { z } from "zod";
import { apiError, apiOk, requireApiPerm, withApi } from "@/core/api/respond";
import { removeReview, setReviewApproved } from "@/features/reviews/service";

/**
 * Una reseña desde la app (2026-12-13). Igual que la moderación web:
 *  - PATCH  { approved } → aprobar u ocultar (resenas/editar).
 *  - DELETE → eliminar (resenas/eliminar).
 */
export const dynamic = "force-dynamic";

const idSchema = z.uuid();
const bodySchema = z.object({ approved: z.boolean() });

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = withApi(
  "admin/resenas/id",
  async (request: Request, ctx: Ctx) => {
    const auth = await requireApiPerm(request, "resenas", "editar");
    if ("response" in auth) return auth.response;
    const id = idSchema.safeParse((await ctx.params).id);
    if (!id.success) return apiError("invalid", "Reseña inválida.");
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return apiError("invalid", "Datos inválidos.");
    await setReviewApproved(id.data, body.data.approved);
    return apiOk({ ok: true });
  },
);

export const DELETE = withApi(
  "admin/resenas/id",
  async (request: Request, ctx: Ctx) => {
    const auth = await requireApiPerm(request, "resenas", "eliminar");
    if ("response" in auth) return auth.response;
    const id = idSchema.safeParse((await ctx.params).id);
    if (!id.success) return apiError("invalid", "Reseña inválida.");
    await removeReview(id.data);
    return apiOk({ ok: true });
  },
);
