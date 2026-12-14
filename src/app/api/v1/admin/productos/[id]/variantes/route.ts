import { z } from "zod";
import { apiError, apiOk, requireApiPerm, withApi } from "@/core/api/respond";
import {
  buildVariantsCandidate,
  fieldErrors,
  validationMessage,
} from "@/features/products/admin-api";
import { respondBusinessError } from "@/features/products/admin-api-http";
import { updateProductFlow, withCosts } from "@/features/products/admin-flow";
import { revalidateProductCaches } from "@/features/products/admin-revalidate";
import { productInputSchema } from "@/features/products/schemas";
import { getProductAdmin } from "@/features/products/services/catalogService";

/**
 * Colores, tamaños y combinaciones de un producto desde la app (2026-12-13,
 * pedido de Ale: la app tiene que poder hacer lo mismo que la web).
 *  - PUT → reemplaza modo de color, colores, precios por color y tamaños
 *          (con su matriz tamaño × color). Permiso productos/editar. Valida y
 *          guarda EXACTAMENTE como el formulario de la web.
 */
export const dynamic = "force-dynamic";

const idSchema = z.uuid();

type Ctx = { params: Promise<{ id: string }> };

export const PUT = withApi(
  "admin/productos/id/variantes",
  async (request: Request, ctx: Ctx) => {
    const auth = await requireApiPerm(request, "productos", "editar");
    if ("response" in auth) return auth.response;

    const id = idSchema.safeParse((await ctx.params).id);
    if (!id.success) return apiError("invalid", "Producto inválido.");

    const body = await request.json().catch(() => null);
    const data = await getProductAdmin(id.data);
    if (!data) return apiError("not_found", "No encontramos el producto.");

    const candidate = buildVariantsCandidate(data.product, data.variants, body);
    if (candidate === null) return apiError("invalid", "Datos inválidos.");
    const parsed = productInputSchema.safeParse(candidate);
    if (!parsed.success) {
      const fields = fieldErrors(parsed.error);
      return apiError("invalid", validationMessage(fields), { fields });
    }
    const withAmort = await withCosts(parsed.data);
    if (!withAmort) {
      return apiError(
        "invalid",
        "No pudimos calcular el costo de producción. Revisá el material, los gramos y el tiempo de impresión del producto.",
      );
    }
    try {
      const product = await updateProductFlow(auth.user.id, id.data, withAmort);
      revalidateProductCaches(product.slug);
      return apiOk({ ok: true });
    } catch (error) {
      return respondBusinessError(error);
    }
  },
);
