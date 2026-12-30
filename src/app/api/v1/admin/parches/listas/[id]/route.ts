import { revalidatePath } from "next/cache";
import { z } from "zod";
import { apiError, apiOk, requireApiPerm, withApi } from "@/core/api/respond";
import { recordAudit } from "@/core/audit";
import { revalidarTienda } from "@/core/cache/tienda";
import { AppError } from "@/core/errors";
import {
  deletePatchList,
  savePatchList,
} from "@/features/products/patch-lists";
import { patchListSchema } from "@/features/products/patches";

/**
 * PATCH / DELETE /api/v1/admin/parches/listas/:id (productos/editar).
 *  - PATCH { name, prices } → cambia la lista y reescribe el precio de los
 *    parches de todos los productos que la usan (`updatedProducts`).
 *  - DELETE → la borra; los productos que la usaban conservan sus precios
 *    como propios.
 */
export const dynamic = "force-dynamic";

function refreshStore() {
  revalidatePath("/admin/productos");
  revalidatePath("/producto/[slug]", "page");
  revalidarTienda();
}

export const PATCH = withApi(
  "admin/parches/listas/id",
  async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
    const auth = await requireApiPerm(request, "productos", "editar");
    if ("response" in auth) return auth.response;
    const id = z.uuid().safeParse((await ctx.params).id);
    if (!id.success) return apiError("invalid", "Lista inválida.");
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
      const { list, updatedProducts } = await savePatchList(
        id.data,
        parsed.data,
      );
      await recordAudit({
        actorId: auth.user.id,
        action: "patch_list.updated",
        entityType: "patch_list",
        entityId: list.id,
        metadata: {
          name: list.name,
          prices: list.prices,
          products: updatedProducts,
        },
      });
      refreshStore();
      return apiOk({ list, updatedProducts });
    } catch (error) {
      if (error instanceof AppError) return apiError("invalid", error.message);
      throw error;
    }
  },
);

export const DELETE = withApi(
  "admin/parches/listas/id",
  async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
    const auth = await requireApiPerm(request, "productos", "editar");
    if ("response" in auth) return auth.response;
    const id = z.uuid().safeParse((await ctx.params).id);
    if (!id.success) return apiError("invalid", "Lista inválida.");
    await deletePatchList(id.data);
    await recordAudit({
      actorId: auth.user.id,
      action: "patch_list.deleted",
      entityType: "patch_list",
      entityId: id.data,
    });
    refreshStore();
    return apiOk({ ok: true });
  },
);
