"use server";

import { revalidatePath, updateTag } from "next/cache";
import { revalidarTienda } from "@/core/cache/tienda";
import { getStaffUser } from "@/core/auth/session";
import { can } from "@/core/auth/permissions";
import { z, type ZodError } from "zod";
import { categoryInputSchema, productInputSchema } from "./schemas";
import {
  archiveProductFlow,
  createCategoryFlow,
  createProductFlow,
  deleteCategoryFlow,
  deleteProductFlow,
  isUniqueViolation,
  publishProductFlow,
  updateCategoryFlow,
  updateProductFlow,
  withCosts,
} from "./admin-flow";
import {
  addProductImage,
  getProductAdmin,
  makeImagePrimary,
  removeProductImage,
  setCategoryImage,
  setProductImageColor,
} from "./services/catalogService";
import type { ProductImage, ProductStatus } from "./types";
import type { ProductFormValues } from "./components/product-form";

type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: { code: string; message: string; fields?: Record<string, string> };
    };

const UNAUTHORIZED = {
  ok: false as const,
  error: { code: "UNAUTHORIZED", message: "No autorizado" },
};

function fieldErrors(error: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".") || "_";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/**
 * El aviso general dice QUÉ dato está mal. El alta por pasos solo muestra este
 * mensaje, así que un "Revisá los datos" a secas dejaba a quien carga sin
 * saber qué corregir (arreglo de Agustín, 2026-11-18).
 */
function invalidMessage(error: ZodError): string {
  const first = error.issues[0]?.message;
  return first ? `Revisá los datos: ${first}` : "Revisá los datos";
}

const NO_AMORT = {
  ok: false as const,
  error: {
    code: "VALIDATION",
    message:
      "Cargá la amortización con la calculadora (gramos/horas y material).",
    fields: { price: "Falta calcular la amortización" },
  },
};

const SLUG_TAKEN = {
  ok: false as const,
  error: {
    code: "VALIDATION",
    message: "Ya existe un producto con ese slug",
    fields: { slug: "Slug en uso" },
  },
};

/** Datos del producto para abrir el modal de edición desde la lista. */
export async function getProductFormDataAction(id: string): Promise<
  ActionResult<{
    name: string;
    status: ProductStatus;
    defaults: ProductFormValues;
    images: ProductImage[];
  }>
> {
  if (!(await can("productos", "ver"))) return UNAUTHORIZED;
  const data = await getProductAdmin(id);
  if (!data) {
    return {
      ok: false,
      error: { code: "NOT_FOUND", message: "No encontrado" },
    };
  }
  const { product, images, variants } = data;
  const defaults: ProductFormValues = {
    name: product.name,
    slug: product.slug,
    description: product.description ?? "",
    categoryId: product.categoryId ?? "",
    price: product.price,
    extrasCost: product.extrasCost ?? "0",
    salePrice: product.salePrice ?? "",
    material: product.material ?? "",
    printTimeMinutes: product.printTimeMinutes?.toString() ?? "",
    weightGrams: product.weightGrams?.toString() ?? "",
    dimensions: product.dimensions ?? "",
    colorMode: product.colorMode === "multi" ? "multi" : "single",
    colors: product.colors ?? [],
    colorPrices: product.colorPrices ?? {},
    patches: product.patches ?? null,
    layerHeight: product.layerHeight ?? "",
    infillPercent: product.infillPercent?.toString() ?? "",
    productionTime: product.productionTime ?? "",
    isFeatured: product.isFeatured,
    status: product.status === "published" ? "published" : "draft",
    variants: variants.map((v) => ({
      label: v.label,
      price: v.priceOverride ?? "",
      colorGrams: v.colorGrams ?? {},
      weightGrams: v.weightGrams ?? "",
      colorPrices: v.colorPrices ?? {},
      extrasCost: v.extrasCost ?? "",
    })),
  };
  return {
    ok: true,
    data: { name: product.name, status: product.status, defaults, images },
  };
}

export async function generateDescriptionAction(
  name: unknown,
): Promise<ActionResult<{ description: string }>> {
  const actor = await getStaffUser();
  if (!actor) return UNAUTHORIZED;
  if (!(await can("productos", "crear"))) return UNAUTHORIZED;
  const parsed = z.string().trim().min(2).max(120).safeParse(name);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "VALIDATION",
        message: "Escribí primero el nombre del producto.",
      },
    };
  }
  try {
    const { generateProductDescription, isAssistantConfigured } =
      await import("@/features/assistant/service");
    if (!isAssistantConfigured()) {
      return {
        ok: false,
        error: {
          code: "NOT_CONFIGURED",
          message: "La generación con IA no está disponible en este momento.",
        },
      };
    }
    const description = await generateProductDescription(parsed.data);
    if (!description) {
      return {
        ok: false,
        error: {
          code: "EMPTY",
          message: "No se pudo generar una descripción. Probá de nuevo.",
        },
      };
    }
    return { ok: true, data: { description } };
  } catch {
    return {
      ok: false,
      error: {
        code: "INTERNAL",
        message: "No se pudo generar la descripción. Probá de nuevo.",
      },
    };
  }
}

export async function createProductAction(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  const actor = await getStaffUser();
  if (!actor) return UNAUTHORIZED;
  if (!(await can("productos", "crear"))) return UNAUTHORIZED;
  const parsed = productInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "VALIDATION",
        message: invalidMessage(parsed.error),
        fields: fieldErrors(parsed.error),
      },
    };
  }
  const data = await withCosts(parsed.data);
  if (!data) return NO_AMORT;
  try {
    // Alta + auditoría: compartido con la API de la app (admin-flow.ts).
    const product = await createProductFlow(actor.id, data);
    revalidatePath("/admin/productos");
    revalidarTienda();
    return { ok: true, data: { id: product.id } };
  } catch (e) {
    if (isUniqueViolation(e)) return SLUG_TAKEN;
    return {
      ok: false,
      error: { code: "INTERNAL", message: "No se pudo crear el producto" },
    };
  }
}

export async function updateProductAction(
  id: string,
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  const actor = await getStaffUser();
  if (!actor) return UNAUTHORIZED;
  if (!(await can("productos", "editar"))) return UNAUTHORIZED;
  const parsed = productInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "VALIDATION",
        message: invalidMessage(parsed.error),
        fields: fieldErrors(parsed.error),
      },
    };
  }
  const data = await withCosts(parsed.data);
  if (!data) return NO_AMORT;
  try {
    const product = await updateProductFlow(actor.id, id, data);
    revalidatePath("/admin/productos");
    revalidarTienda();
    revalidatePath(`/producto/${product.slug}`);
    return { ok: true, data: { id: product.id } };
  } catch (e) {
    if (isUniqueViolation(e)) return SLUG_TAKEN;
    return {
      ok: false,
      error: { code: "INTERNAL", message: "No se pudo actualizar el producto" },
    };
  }
}

export async function publishProductAction(id: string): Promise<ActionResult> {
  const actor = await getStaffUser();
  if (!actor) return UNAUTHORIZED;
  if (!(await can("productos", "editar"))) return UNAUTHORIZED;
  try {
    await publishProductFlow(actor.id, id);
    revalidatePath("/admin/productos");
    revalidarTienda();
    return { ok: true, data: undefined };
  } catch (e) {
    return {
      ok: false,
      error: {
        code: "VALIDATION",
        message: e instanceof Error ? e.message : "No se pudo publicar",
      },
    };
  }
}

export async function archiveProductAction(id: string): Promise<ActionResult> {
  const actor = await getStaffUser();
  if (!actor) return UNAUTHORIZED;
  if (!(await can("productos", "eliminar"))) return UNAUTHORIZED;
  try {
    await archiveProductFlow(actor.id, id);
    revalidatePath("/admin/productos");
    revalidarTienda();
    return { ok: true, data: undefined };
  } catch (e) {
    return {
      ok: false,
      error: {
        code: "INTERNAL",
        message: e instanceof Error ? e.message : "No se pudo archivar",
      },
    };
  }
}

/**
 * Borra un producto DEFINITIVAMENTE. Autorización en el servidor (permiso
 * "productos"/"eliminar"). El historial de pedidos se conserva (snapshot +
 * product_id → null). Queda registrado en auditoría.
 */
export async function deleteProductAction(id: string): Promise<ActionResult> {
  const actor = await getStaffUser();
  if (!actor) return UNAUTHORIZED;
  if (!(await can("productos", "eliminar"))) return UNAUTHORIZED;
  try {
    await deleteProductFlow(actor.id, id);
    revalidatePath("/admin/productos");
    revalidarTienda();
    return { ok: true, data: undefined };
  } catch (e) {
    return {
      ok: false,
      error: {
        code: "INTERNAL",
        message: e instanceof Error ? e.message : "No se pudo eliminar",
      },
    };
  }
}

// --- Imágenes ---

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 8 * 1024 * 1024;
const uuidSchema = z.uuid();

function validationError(message: string) {
  return { ok: false as const, error: { code: "VALIDATION", message } };
}

export async function uploadProductImageAction(
  formData: FormData,
): Promise<ActionResult<{ id: string; url: string }>> {
  if (!(await can("productos", "editar"))) return UNAUTHORIZED;
  const productId = formData.get("productId");
  const file = formData.get("file");
  if (
    typeof productId !== "string" ||
    !uuidSchema.safeParse(productId).success
  ) {
    return validationError("Producto inválido");
  }
  if (!(file instanceof File)) return validationError("Falta el archivo");
  if (!ALLOWED_TYPES.includes(file.type)) {
    return validationError("Formato no permitido (JPG, PNG o WebP)");
  }
  if (file.size > MAX_BYTES) {
    return validationError("El archivo supera los 8 MB");
  }
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const posRaw = formData.get("position");
    const position =
      typeof posRaw === "string" && /^\d{1,3}% \d{1,3}%$/.test(posRaw)
        ? posRaw
        : "50% 50%";
    const scaleRaw = formData.get("scale");
    const scale =
      typeof scaleRaw === "string" && /^\d(\.\d{1,2})?$/.test(scaleRaw)
        ? scaleRaw
        : "1";
    // Imagen por color (opcional): la foto del producto en ESE color.
    // El tope va con `variant_label` (120): una combinación multicolor como
    // "Negro + Rojo + Azul + Amarillo + Blanco" pasa los 40 y, truncada, ya no
    // coincidía con la etiqueta → la galería nunca encontraba la foto.
    const colorRaw = formData.get("color");
    const color =
      typeof colorRaw === "string" && colorRaw.trim().length > 0
        ? colorRaw.trim().slice(0, 120)
        : null;
    const image = await addProductImage(
      productId,
      bytes,
      position,
      scale,
      color,
    );
    revalidatePath(`/admin/productos/${productId}/editar`);
    revalidarTienda();
    return { ok: true, data: { id: image.id, url: image.url } };
  } catch {
    return {
      ok: false,
      error: { code: "INTERNAL", message: "No se pudo subir la imagen" },
    };
  }
}

/** Sube/actualiza la imagen de una categoría (reusa el Storage de productos). */
export async function uploadCategoryImageAction(
  formData: FormData,
): Promise<ActionResult<{ url: string }>> {
  if (!(await can("productos", "editar"))) return UNAUTHORIZED;
  const categoryId = formData.get("categoryId");
  const file = formData.get("file");
  if (
    typeof categoryId !== "string" ||
    !uuidSchema.safeParse(categoryId).success
  ) {
    return validationError("Categoría inválida");
  }
  if (!(file instanceof File)) return validationError("Falta el archivo");
  if (!ALLOWED_TYPES.includes(file.type)) {
    return validationError("Formato no permitido (JPG, PNG o WebP)");
  }
  if (file.size > MAX_BYTES) {
    return validationError("El archivo supera los 8 MB");
  }
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const url = await setCategoryImage(categoryId, bytes);
    revalidatePath("/admin/categorias");
    updateTag("categories");
    revalidarTienda();
    revalidatePath("/", "layout");
    return { ok: true, data: { url } };
  } catch {
    return {
      ok: false,
      error: { code: "INTERNAL", message: "No se pudo subir la imagen" },
    };
  }
}

export async function deleteProductImageAction(
  imageId: string,
): Promise<ActionResult> {
  if (!(await can("productos", "editar"))) return UNAUTHORIZED;
  if (!uuidSchema.safeParse(imageId).success) {
    return validationError("Imagen inválida");
  }
  try {
    const productId = await removeProductImage(imageId);
    revalidatePath(`/admin/productos/${productId}/editar`);
    revalidarTienda();
    return { ok: true, data: undefined };
  } catch (e) {
    return {
      ok: false,
      error: {
        code: "INTERNAL",
        message: e instanceof Error ? e.message : "No se pudo borrar la imagen",
      },
    };
  }
}

/**
 * Asigna (o saca, con `null`) el color de una foto YA cargada.
 *
 * Sin esto no había forma de arreglar una foto subida desde el gestor de
 * edición, que siempre guardaba color nulo: la galería de la tienda no saltaba
 * a la foto del color porque el dato no existía (bug 2026-08-09).
 */
export async function setImageColorAction(
  imageId: string,
  color: string | null,
): Promise<ActionResult> {
  if (!(await can("productos", "editar"))) return UNAUTHORIZED;
  if (!uuidSchema.safeParse(imageId).success) {
    return validationError("Imagen inválida");
  }
  const limpio =
    typeof color === "string" && color.trim().length > 0
      ? color.trim().slice(0, 120)
      : null;
  try {
    const productId = await setProductImageColor(imageId, limpio);
    revalidatePath(`/admin/productos/${productId}/editar`);
    revalidatePath("/admin/productos");
    revalidarTienda();
    // La tienda muestra la foto por color: sin esto el cambio no se ve hasta
    // que caduque el caché del catálogo.
    revalidatePath("/", "layout");
    return { ok: true, data: undefined };
  } catch {
    return {
      ok: false,
      error: { code: "INTERNAL", message: "No se pudo asignar el color" },
    };
  }
}

export async function setPrimaryImageAction(
  productId: string,
  imageId: string,
): Promise<ActionResult> {
  if (!(await can("productos", "editar"))) return UNAUTHORIZED;
  if (
    !uuidSchema.safeParse(productId).success ||
    !uuidSchema.safeParse(imageId).success
  ) {
    return validationError("Datos inválidos");
  }
  try {
    await makeImagePrimary(productId, imageId);
    revalidatePath(`/admin/productos/${productId}/editar`);
    revalidarTienda();
    return { ok: true, data: undefined };
  } catch {
    return {
      ok: false,
      error: { code: "INTERNAL", message: "No se pudo marcar como principal" },
    };
  }
}

// --- Categorías ---

const CATEGORY_TAKEN = {
  ok: false as const,
  error: {
    code: "VALIDATION",
    message: "Ya existe una categoría con ese nombre o slug",
    fields: { slug: "Nombre o slug en uso" },
  },
};

export async function createCategoryAction(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  const actor = await getStaffUser();
  if (!actor) return UNAUTHORIZED;
  if (!(await can("productos", "crear"))) return UNAUTHORIZED;
  const parsed = categoryInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "VALIDATION",
        message: "Revisá los datos",
        fields: fieldErrors(parsed.error),
      },
    };
  }
  try {
    const category = await createCategoryFlow(actor.id, parsed.data);
    revalidatePath("/admin/categorias");
    updateTag("categories");
    revalidarTienda();
    return { ok: true, data: { id: category.id } };
  } catch (e) {
    if (isUniqueViolation(e)) return CATEGORY_TAKEN;
    return {
      ok: false,
      error: { code: "INTERNAL", message: "No se pudo crear la categoría" },
    };
  }
}

export async function updateCategoryAction(
  id: string,
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  const actor = await getStaffUser();
  if (!actor) return UNAUTHORIZED;
  if (!(await can("productos", "editar"))) return UNAUTHORIZED;
  const parsed = categoryInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "VALIDATION",
        message: "Revisá los datos",
        fields: fieldErrors(parsed.error),
      },
    };
  }
  try {
    const category = await updateCategoryFlow(actor.id, id, parsed.data);
    revalidatePath("/admin/categorias");
    updateTag("categories");
    revalidarTienda();
    return { ok: true, data: { id: category.id } };
  } catch (e) {
    if (isUniqueViolation(e)) return CATEGORY_TAKEN;
    return {
      ok: false,
      error: {
        code: "INTERNAL",
        message: "No se pudo actualizar la categoría",
      },
    };
  }
}

export async function deleteCategoryAction(id: string): Promise<ActionResult> {
  const actor = await getStaffUser();
  if (!actor) return UNAUTHORIZED;
  if (!(await can("productos", "eliminar"))) return UNAUTHORIZED;
  if (!uuidSchema.safeParse(id).success) {
    return validationError("Categoría inválida");
  }
  try {
    await deleteCategoryFlow(actor.id, id);
    revalidatePath("/admin/categorias");
    updateTag("categories");
    revalidarTienda();
    return { ok: true, data: undefined };
  } catch (e) {
    return {
      ok: false,
      error: {
        code: "VALIDATION",
        message:
          e instanceof Error ? e.message : "No se pudo borrar la categoría",
      },
    };
  }
}
