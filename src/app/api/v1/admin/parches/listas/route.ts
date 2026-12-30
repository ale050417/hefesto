import { revalidatePath } from "next/cache";
import { apiError, apiOk, requireApiPerm, withApi } from "@/core/api/respond";
import { recordAudit } from "@/core/audit";
import { revalidarTienda } from "@/core/cache/tienda";
import { AppError } from "@/core/errors";
import { listPatchLists, savePatchList } from "@/features/products/patch-lists";
import { patchListSchema } from "@/features/products/patches";

/**
 * Listas generales de precios de parches para la app (arreglo de Agustín,
 * 2026-12-30). Mismo servicio que el panel web.
 *  - GET  → todas las listas, con cuántos productos usa cada una (productos/ver).
 *  - POST { name, prices } → crea una lista (productos/editar).
 */
export const dynamic = "force-dynamic";

export const GET = withApi("admin/parches/listas", async (request: Request) => {
  const auth = await requireApiPerm(request, "productos", "ver");
  if ("response" in auth) return auth.response;
  return apiOk({ items: await listPatchLists() });
});

export const POST = withApi(
  "admin/parches/listas",
  async (request: Request) => {
    const auth = await requireApiPerm(request, "productos", "editar");
    if ("response" in auth) return auth.response;
    const parsed = patchListSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success) {
      return apiError(
        "invalid",
        parsed.error.issues[0]?.message ?? "Revisá los datos de la lista.",
      );
    }
    try {
      const { list } = await savePatchList(null, parsed.data);
      await recordAudit({
        actorId: auth.user.id,
        action: "patch_list.created",
        entityType: "patch_list",
        entityId: list.id,
        metadata: { name: list.name, prices: list.prices },
      });
      revalidatePath("/admin/productos");
      revalidarTienda();
      return apiOk({ list }, { status: 201 });
    } catch (error) {
      if (error instanceof AppError) return apiError("invalid", error.message);
      throw error;
    }
  },
);
