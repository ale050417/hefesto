import { apiOk, requireApiPerm, withApi } from "@/core/api/respond";
import { listReviewsForModeration } from "@/features/reviews/service";

/**
 * GET /api/v1/admin/resenas — reseñas para moderar desde la app (2026-12-13,
 * pedido de Ale: la app y la web de la mano). Mismo servicio que
 * /admin/resenas. Permiso resenas/ver.
 */
export const dynamic = "force-dynamic";

export const GET = withApi("admin/resenas", async (request: Request) => {
  const auth = await requireApiPerm(request, "resenas", "ver");
  if ("response" in auth) return auth.response;
  const rows = await listReviewsForModeration();
  return apiOk({
    items: rows.map((r) => ({
      id: r.id,
      productId: r.productId,
      productName: r.productName ?? null,
      authorName: r.authorName,
      rating: r.rating,
      comment: r.comment ?? null,
      isApproved: r.isApproved,
      createdAt: r.createdAt,
    })),
    pending: rows.filter((r) => !r.isApproved).length,
  });
});
