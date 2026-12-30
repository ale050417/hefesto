import {
  countImages,
  countProductsForAdmin,
  countProductsInCategory,
  countChildCategories,
  deleteCategoryRow,
  deleteImageRow,
  findAllForAdmin,
  findBySlug,
  findCategories,
  findCategoryById,
  findImageById,
  findMaterials,
  deleteProductRow,
  findProductById,
  findPublished,
  findProductsForSale,
  findVariantsForSale,
  findPublishedSlugs,
  findRelated,
  findTopSelling,
  insertCategory,
  insertImage,
  insertProduct,
  listCategoriesWithCount,
  listImagesByProduct,
  listVariantsByProduct,
  replaceProductVariants,
  setImageColorRow,
  setImagePositionRow,
  setImagesOrder,
  setPrimaryImage,
  setProductStatus,
  updateCategoryRow,
  productSlugExists,
  updateProductRow,
} from "../repository";
import { isDescendantOf } from "../category-tree";
import { NotFoundError, ValidationError } from "@/core/errors";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { TAG_TIENDA, TIENDA_SEGUNDOS } from "@/core/cache/tienda";
import { randomUUID } from "node:crypto";
import {
  deleteObject,
  optimizeImage,
  storeImage,
  uploadObject,
} from "@/core/storage";
import { priceRange } from "../pricing";
import type { ProductPatches } from "../patches";
import { resolveProductPatches } from "../patch-lists";
import { isNewProduct } from "../new-product";
import {
  productFilterSchema,
  type CategoryInput,
  type ProductFilter,
  type ProductInput,
} from "../schemas";
import type {
  AdminProductPage,
  AdminProductRow,
  CatalogPage,
  Category,
  CategoryWithCount,
  HomeData,
  NewProduct,
  Product,
  ProductDetailView,
  ProductImage,
  ProductStatus,
  ProductView,
  ProductWithRelations,
} from "../types";

/**
 * Convierte un producto de la base en un DTO de vista con todo calculado
 * (precio efectivo, % de descuento, imagen principal, "desde"). Pura y testeable.
 */
export function toProductView(p: ProductWithRelations): ProductView {
  const price = Number(p.price);
  const sale = p.salePrice !== null ? Number(p.salePrice) : null;
  const isOnSale = sale !== null && sale < price;
  const effectivePrice = isOnSale ? sale : price;
  const discountPercent = isOnSale
    ? Math.round((1 - sale / price) * 100)
    : null;
  const primary = p.images.find((i) => i.isPrimary) ?? p.images[0] ?? null;

  // Precio de la TARJETA: el mínimo realmente comprable (tamaños × colores),
  // no `products.price` crudo. Un tamaño con precio propio reemplaza a la base
  // y a la oferta, así que la base podía ser un precio fantasma: el casco
  // figuraba en $1.200 y adentro valía mucho más (bug 2026-07-29).
  const range = priceRange({
    price,
    salePrice: sale,
    colorMode: p.colorMode === "multi" ? "multi" : "single",
    colors: p.colors ?? [],
    colorPrices: p.colorPrices ?? {},
    variants: p.variants.map((v) => ({
      price: v.priceOverride !== null ? Number(v.priceOverride) : null,
      colorPrices: v.colorPrices ?? {},
    })),
  });
  // La oferta solo se anuncia si de verdad es lo que se paga: con tamaños con
  // precio propio el sale_price no se aplica, y mostrar "-30%" ahí es mentirle
  // al cliente.
  const saleApplies = isOnSale && sale !== null && range.min === sale;
  const colorMode = p.colorMode === "multi" ? "multi" : "single";
  const needsChoice =
    p.variants.length > 0 ||
    (colorMode === "single" && (p.colors ?? []).length > 0);

  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    price,
    salePrice: sale,
    effectivePrice,
    isOnSale,
    discountPercent,
    hasVariants: p.variants.length > 0,
    displayPrice: range.min,
    priceFrom: range.from,
    saleApplies,
    needsChoice,
    // Multicolor: la pieza lleva SIEMPRE esta combinación (no se elige).
    lineColor:
      colorMode === "multi" && (p.colors ?? []).length > 0
        ? (p.colors ?? []).join(" + ")
        : null,
    // Calculado por fecha: ya no hay casilla que tildar (2026-07-29).
    isNew: isNewProduct(p.createdAt),
    isFeatured: p.isFeatured,
    material: p.material,
    categoryId: p.categoryId,
    category: p.category
      ? { name: p.category.name, slug: p.category.slug }
      : null,
    primaryImage: primary
      ? {
          url: primary.url,
          alt: primary.alt ?? p.name,
          position: primary.position,
          scale: Number(primary.scale),
        }
      : null,
  };
}

/** Catálogo público: productos publicados con filtros, orden y paginación. */
export async function quickSearch(
  q: string,
  limit = 6,
): Promise<ProductView[]> {
  const term = q.trim();
  if (term.length < 2) return [];
  const { items } = await findPublished({
    q: term,
    sort: "newest",
    page: 1,
    pageSize: limit,
  });
  return items.map(toProductView);
}

const listProductsUncached = async (
  filter: ProductFilter,
): Promise<CatalogPage> => {
  const { items, total } = await findPublished(filter);
  return {
    items: items.map(toProductView),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
    totalPages: Math.max(1, Math.ceil(total / filter.pageSize)),
  };
};

// Catálogo cacheado POR COMBINACIÓN de filtros (la key incluye el filtro
// serializado). Igual que la home: evita pegarle a la base en cada visita.
export async function listProducts(
  filter: ProductFilter,
): Promise<CatalogPage> {
  const cached = unstable_cache(
    () => listProductsUncached(filter),
    ["catalog-list", JSON.stringify(filter)],
    { revalidate: TIENDA_SEGUNDOS, tags: [TAG_TIENDA, "categories"] },
  );
  return cached();
}

// Dedupe POR REQUEST (React cache): la página de producto pide el mismo slug
// tres veces (generateMetadata + page + relacionados). Con esto la base se
// consulta UNA vez por request; entre requests no cachea nada (dato fresco).
const findBySlugCached = cache(findBySlug);

/** Detalle de un producto publicado (o null para 404). */
export async function getProductBySlug(
  slug: string,
): Promise<ProductDetailView | null> {
  const p = await findBySlugCached(slug);
  if (!p) return null;
  return {
    ...toProductView(p),
    description: p.description,
    printTimeMinutes: p.printTimeMinutes,
    weightGrams: p.weightGrams,
    dimensions: p.dimensions,
    colorMode: p.colorMode === "multi" ? "multi" : "single",
    colors: p.colors ?? [],
    colorPrices: p.colorPrices ?? {},
    patches: p.patches ?? null,
    layerHeight: p.layerHeight,
    infillPercent: p.infillPercent,
    productionTime: p.productionTime,
    images: p.images.map((i) => ({
      url: i.url,
      alt: i.alt ?? p.name,
      position: i.position,
      scale: Number(i.scale),
      // Imagen por color: la galería salta a esta foto al elegir el color.
      color: i.color ?? null,
    })),
    variants: p.variants.map((v) => ({
      id: v.id,
      label: v.label,
      price: v.priceOverride !== null ? Number(v.priceOverride) : null,
      // Matriz tamaño × color: precio del color DENTRO de este tamaño.
      colorPrices: v.colorPrices ?? {},
    })),
  };
}

/** Categorías para filtros y navegación. */
// Categorías cacheadas: se leen en el footer (TODAS las páginas), la home
// y el catálogo, y casi no cambian. Quita una query por render en toda la app.
export const listCategories = unstable_cache(
  async (): Promise<Category[]> => findCategories(),
  ["categories-public"],
  { revalidate: TIENDA_SEGUNDOS, tags: [TAG_TIENDA, "categories"] },
);

/** Productos relacionados (misma categoría) a partir del slug. */
export async function getRelatedProducts(
  slug: string,
  limit = 4,
): Promise<ProductView[]> {
  const product = await findBySlugCached(slug);
  if (!product) return [];
  const related = await findRelated({
    productId: product.id,
    categoryId: product.categoryId,
    limit,
  });
  return related.map(toProductView);
}

/** Datos para la Home: destacados, nuevos, ofertas y categorías. */
// Vidriera cacheada (estabilización 2026-07): la home es la página más
// visitada y disparaba 4 queries EN CADA visita (force-dynamic), lo que con el
// pool acotado saturaba las conexiones. Cada alta o cambio la
// vence con `revalidarTienda()`, así que se ve en la visita siguiente.
const getHomeDataUncached = async (): Promise<HomeData> => {
  const section = (extra: Record<string, unknown>) =>
    productFilterSchema.parse({ pageSize: 8, ...extra });

  const [featured, latest, onSale, categories] = await Promise.all([
    // "Más vendidos" real: unidades vendidas online + mostrador (Ale,
    // 2026-08-09), no un checkbox manual. Completa con los más nuevos si
    // todavía no hay 4 productos con ventas. Se muestran solo 4 en el home
    // (pedido de Ale, 2026-08-09).
    findTopSelling(4),
    // "Nuevos lanzamientos" = los 8 publicados MÁS RECIENTES (el orden por
    // defecto es `newest`). Antes filtraba por la casilla `is_new`, así que si
    // el dueño no la tildaba la sección quedaba vacía: publicar un producto ya
    // ES el lanzamiento, no hace falta declararlo (decisión Ale 2026-07-29).
    findPublished(section({})),
    findPublished(section({ onSale: "true" })),
    // La tienda cuenta SOLO publicados: una categoría con puros borradores no
    // debe figurar como si tuviera productos.
    listCategoriesWithCount(undefined, { publishedOnly: true }),
  ]);

  return {
    featured: featured.map(toProductView),
    latest: latest.items.map(toProductView),
    onSale: onSale.items.map(toProductView),
    categories,
  };
};

export const getHomeData = unstable_cache(getHomeDataUncached, ["home-data"], {
  revalidate: TIENDA_SEGUNDOS,
  tags: [TAG_TIENDA, "categories"],
});

/** Materiales disponibles para el filtro del catálogo. */
// Materiales cacheados (facetas del catálogo; casi estáticos).
export const listMaterials = unstable_cache(
  async (): Promise<string[]> => findMaterials(),
  ["materials-public"],
  { revalidate: TIENDA_SEGUNDOS, tags: [TAG_TIENDA] },
);

/** Slugs publicados (para el sitemap). */
export async function listPublishedSlugs(): Promise<
  { slug: string; updatedAt: Date }[]
> {
  return findPublishedSlugs();
}

// --- Escrituras (admin, Cap. 11) ---

function toRow(input: ProductInput) {
  return {
    name: input.name,
    slug: input.slug,
    description: input.description ?? null,
    categoryId: input.categoryId ?? null,
    price: input.price.toString(),
    salePrice: input.salePrice != null ? input.salePrice.toString() : null,
    material: input.material ?? null,
    printTimeMinutes: input.printTimeMinutes ?? null,
    weightGrams: input.weightGrams ?? null,
    dimensions: input.dimensions ?? null,
    colorMode: input.colorMode,
    colors: input.colors,
    colorPrices: input.colorPrices,
    ...(input.patches !== undefined
      ? {
          patches: input.patches
            ? input.patches.mode === "choice"
              ? {
                  mode: "choice" as const,
                  prices: Object.fromEntries(
                    Object.entries(input.patches.prices).filter(
                      (e): e is [string, number] => e[1] != null,
                    ),
                  ),
                  // Lista general de precios y tope de parches (0097).
                  ...(input.patches.listId
                    ? {
                        listId: input.patches.listId,
                        ...(input.patches.max
                          ? { max: input.patches.max }
                          : {}),
                      }
                    : {}),
                }
              : { mode: "included" as const }
            : null,
        }
      : {}),
    layerHeight: input.layerHeight ?? null,
    infillPercent: input.infillPercent ?? null,
    productionTime: input.productionTime ?? null,
    amortization:
      input.amortization != null ? input.amortization.toString() : null,
    profit: input.profit != null ? input.profit.toString() : null,
    isFeatured: input.isFeatured,
  };
}

/** Crea un producto (nace como borrador). */
/** Slug unico: si el derivado del nombre ya existe, agrega -2, -3, ... */
async function ensureUniqueSlug(base: string): Promise<string> {
  const clean = base || "producto";
  let slug = clean;
  let n = 2;
  while (await productSlugExists(slug)) {
    slug = `${clean}-${n++}`;
  }
  return slug;
}

/** Mapea las variantes del form (label + price + gramos por color) a filas. */
function toVariantRows(variants: ProductInput["variants"]): {
  label: string;
  priceOverride: string | null;
  colorGrams: Record<string, number> | null;
  weightGrams: string | null;
  colorPrices: Record<string, number> | null;
  extrasCost: string | null;
}[] {
  return (variants ?? [])
    .filter((v) => v.label.trim().length > 0)
    .map((v) => {
      // Solo guardamos los colores con gramos > 0. Vacío → null (usa el producto).
      const grams = Object.fromEntries(
        Object.entries(v.colorGrams ?? {}).filter(([, g]) => g > 0),
      );
      // Matriz: precios por color de este tamaño (> 0). Vacío → null.
      const prices = Object.fromEntries(
        Object.entries(v.colorPrices ?? {}).filter(([, p]) => p > 0),
      );
      return {
        label: v.label.trim(),
        priceOverride: v.price != null ? v.price.toString() : null,
        colorGrams: Object.keys(grams).length > 0 ? grams : null,
        // Peso del tamaño (color único). > 0 → se guarda; si no, null (usa producto).
        weightGrams:
          v.weightGrams != null && v.weightGrams > 0
            ? v.weightGrams.toString()
            : null,
        colorPrices: Object.keys(prices).length > 0 ? prices : null,
        // Insumo de ESTE tamaño: null = usa el del producto; 0 vale (no lleva).
        extrasCost: v.extrasCost != null ? v.extrasCost.toString() : null,
      };
    });
}

export async function createProduct(raw: ProductInput): Promise<Product> {
  // Con lista general de parches, los precios salen de la lista (no del form).
  const input = { ...raw, patches: await resolveProductPatches(raw.patches) };
  const slug = await ensureUniqueSlug(input.slug);
  const product = await insertProduct({
    ...toRow(input),
    slug,
    status: input.status ?? "draft",
    // Costo de insumos (aparte del precio). Default 0 si no se cargó.
    extrasCost: input.extrasCost != null ? input.extrasCost.toString() : "0",
  });
  // Tamaños con su precio (opcional). El checkout cobra el precio del tamaño.
  await replaceProductVariants(product.id, toVariantRows(input.variants));
  return product;
}

/** Actualiza un producto existente. */
export async function updateProduct(
  id: string,
  raw: ProductInput,
): Promise<Product> {
  const input = { ...raw, patches: await resolveProductPatches(raw.patches) };
  // extras_cost solo se pisa si el form lo trae (undefined = preservar el valor
  // guardado; así una edición que no toca insumos no los borra).
  const row = await updateProductRow(id, {
    ...toRow(input),
    ...(input.extrasCost !== undefined
      ? {
          extrasCost:
            input.extrasCost != null ? input.extrasCost.toString() : "0",
        }
      : {}),
  });
  if (!row) throw new NotFoundError("Producto no encontrado");
  // Reemplaza el set de tamaños (borra + reinserta; seguro por snapshot de label).
  await replaceProductVariants(id, toVariantRows(input.variants));
  return row;
}

/** Publica un producto. Regla: no se puede publicar sin imágenes (Cap. 11). */
export async function publishProduct(id: string): Promise<Product> {
  const product = await findProductById(id);
  if (!product) throw new NotFoundError("Producto no encontrado");
  const images = await countImages(id);
  if (images === 0) {
    throw new ValidationError("No se puede publicar un producto sin imágenes");
  }
  const row = await setProductStatus(id, "published");
  if (!row) throw new NotFoundError("Producto no encontrado");
  return row;
}

/** Archiva un producto (borrado lógico: lo esconde de la tienda, se conserva). */
export async function archiveProduct(id: string): Promise<Product> {
  const row = await setProductStatus(id, "archived");
  if (!row) throw new NotFoundError("Producto no encontrado");
  return row;
}

/**
 * Borra un producto DEFINITIVAMENTE (no reversible). El historial de pedidos se
 * conserva: la línea guarda su snapshot y su product_id queda en null. Se borran
 * en cascada las imágenes/variantes/reseñas/favoritos del producto. Devuelve el
 * id borrado.
 */
export async function deleteProduct(id: string): Promise<string> {
  const product = await findProductById(id);
  if (!product) throw new NotFoundError("Producto no encontrado");
  await removeAllProductImageFiles(id);
  const deletedId = await deleteProductRow(id);
  if (!deletedId) throw new NotFoundError("Producto no encontrado");
  return deletedId;
}

// --- Imágenes de producto (admin) ---

const IMAGES_BUCKET = "products";

function storagePathFromUrl(url: string): string | null {
  const marker = `/object/public/${IMAGES_BUCKET}/`;
  const i = url.indexOf(marker);
  return i === -1 ? null : url.slice(i + marker.length);
}

/** Procesa (webp + resize), sube a Storage y registra la imagen. */
export async function addProductImage(
  productId: string,
  bytes: Buffer,
  position = "50% 50%",
  scale = "1",
  color: string | null = null,
): Promise<ProductImage> {
  const { url } = await storeImage(
    IMAGES_BUCKET,
    `${productId}/${randomUUID()}`,
    bytes,
  );
  const count = await countImages(productId);
  return insertImage({
    productId,
    url,
    alt: null,
    sortOrder: count,
    isPrimary: count === 0,
    position,
    scale,
    // Imagen por color: al elegir ese color en la tienda, la galería salta acá.
    color,
  });
}

/**
 * Sube/actualiza la imagen de una CATEGORÍA (además del ícono). Optimiza a webp,
 * la guarda en Storage y setea `image_url`. Reusa la misma infra que productos.
 */
export async function setCategoryImage(
  categoryId: string,
  bytes: Buffer,
): Promise<string> {
  const webp = await optimizeImage(bytes);
  const path = `categories/${categoryId}/${randomUUID()}.webp`;
  const url = await uploadObject(IMAGES_BUCKET, path, webp, "image/webp");
  await updateCategoryRow(categoryId, { imageUrl: url });
  return url;
}

/** Borra una imagen (Storage + base) y devuelve el productId. */
export async function removeProductImage(imageId: string): Promise<string> {
  const image = await findImageById(imageId);
  if (!image) throw new Error("Imagen no encontrada");
  const path = storagePathFromUrl(image.url);
  if (path) await deleteObject(IMAGES_BUCKET, path);
  await deleteImageRow(imageId);
  const rest = await listImagesByProduct(image.productId);
  const first = rest[0];
  if (first && !rest.some((i) => i.isPrimary)) {
    await setPrimaryImage(image.productId, first.id);
  }
  return image.productId;
}

/**
 * Borra los ARCHIVOS de Storage de todas las imágenes del producto. Best-effort:
 * las FILAS caen por cascade al borrar el producto; esto evita archivos huérfanos.
 * No lanza si algo falla (no queremos bloquear el borrado por la limpieza).
 */
async function removeAllProductImageFiles(productId: string): Promise<void> {
  try {
    const images = await listImagesByProduct(productId);
    await Promise.all(
      images.map(async (img) => {
        const path = storagePathFromUrl(img.url);
        if (path) await deleteObject(IMAGES_BUCKET, path).catch(() => {});
      }),
    );
  } catch {
    // Best-effort: si falla la limpieza de Storage, seguimos con el borrado.
  }
}

export async function makeImagePrimary(
  productId: string,
  imageId: string,
): Promise<void> {
  await setPrimaryImage(productId, imageId);
}

/**
 * Cambia el COLOR de una imagen ya cargada (o lo saca con `null`).
 *
 * Existe porque el alta por wizard guardaba el color de cada foto pero el
 * gestor de la EDICIÓN no: toda foto subida o recargada desde ahí quedaba sin
 * color y la galería de la tienda no tenía a qué saltar (bug 2026-08-09).
 * Devuelve el productId para revalidar la pantalla correcta.
 */
export async function setProductImageColor(
  imageId: string,
  color: string | null,
): Promise<string> {
  const row = await setImageColorRow(imageId, color);
  if (!row) throw new Error("Imagen no encontrada");
  return row.productId;
}

/** Encuadre de una foto ya cargada (la app lo cambia arrastrándola). */
export async function setProductImagePosition(
  imageId: string,
  position: string,
): Promise<void> {
  await setImagePositionRow(imageId, position);
}

/** Orden de las fotos del producto (`ids` en el orden nuevo). */
export async function reorderProductImages(
  productId: string,
  ids: string[],
): Promise<void> {
  await setImagesOrder(productId, ids);
}

export async function listProductImages(
  productId: string,
): Promise<ProductImage[]> {
  return listImagesByProduct(productId);
}

/**
 * Material + peso de un producto, para el descuento de filamento por ventas
 * (hook de stock en orders). Liviano a propósito: no arrastra imágenes.
 */
export async function getProductPrintSpecs(id: string): Promise<{
  material: string | null;
  weightGrams: number | null;
  colorMode: "single" | "multi";
  colors: string[];
  /** Multicolor: gramos por color del PRODUCTO (columna color_prices reusada). */
  colorGrams: Record<string, number>;
  /** Material POR tamaño: si el tamaño vendido tiene lo suyo, manda sobre el producto.
   * colorGrams (multicolor) y weightGrams (color único, en gramos). */
  variants: Array<{
    label: string;
    colorGrams: Record<string, number> | null;
    weightGrams: number | null;
  }>;
} | null> {
  const product = await findProductById(id);
  if (!product) return null;
  const variants = await listVariantsByProduct(id);
  return {
    material: product.material ?? null,
    weightGrams: product.weightGrams ?? null,
    colorMode: product.colorMode === "multi" ? "multi" : "single",
    colors: product.colors ?? [],
    colorGrams: product.colorPrices ?? {},
    variants: variants.map((v) => ({
      label: v.label,
      colorGrams: v.colorGrams,
      weightGrams: v.weightGrams !== null ? Number(v.weightGrams) : null,
    })),
  };
}

/** Trae un producto (cualquier estado) + imágenes + tamaños, para el form de edición. */
export async function getProductAdmin(id: string): Promise<{
  product: Product;
  images: ProductImage[];
  variants: {
    label: string;
    priceOverride: string | null;
    colorGrams: Record<string, number> | null;
    weightGrams: string | null;
    colorPrices: Record<string, number> | null;
    extrasCost: string | null;
  }[];
} | null> {
  const product = await findProductById(id);
  if (!product) return null;
  const [images, variants] = await Promise.all([
    listImagesByProduct(id),
    listVariantsByProduct(id),
  ]);
  return {
    product,
    images,
    variants: variants.map((v) => ({
      label: v.label,
      priceOverride: v.priceOverride,
      colorGrams: v.colorGrams,
      weightGrams: v.weightGrams,
      colorPrices: v.colorPrices,
      extrasCost: v.extrasCost,
    })),
  };
}

// --- Listado admin ---

function toAdminRow(p: ProductWithRelations): AdminProductRow {
  const primary = p.images.find((i) => i.isPrimary) ?? p.images[0] ?? null;
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    status: p.status,
    price: Number(p.price),
    salePrice: p.salePrice != null ? Number(p.salePrice) : null,
    material: p.material ?? null,
    // Calculado por fecha: ya no hay casilla que tildar (2026-07-29).
    isNew: isNewProduct(p.createdAt),
    categoryId: p.categoryId ?? null,
    categoryName: p.category?.name ?? null,
    primaryImage: primary?.url ?? null,
  };
}

export async function listProductsAdmin(opts: {
  search?: string;
  status?: ProductStatus;
  page: number;
  pageSize: number;
}): Promise<AdminProductPage> {
  const { items, total } = await findAllForAdmin(opts);
  return {
    items: items.map(toAdminRow),
    total,
    page: opts.page,
    pageSize: opts.pageSize,
    totalPages: Math.max(1, Math.ceil(total / opts.pageSize)),
  };
}

/**
 * Listado del admin con las relaciones completas (imágenes y tamaños) y todos
 * los filtros que usa la app móvil. `listProductsAdmin` (la web) queda igual.
 */
export async function listProductsAdminFull(
  opts: Parameters<typeof findAllForAdmin>[0],
): Promise<{ items: ProductWithRelations[]; total: number }> {
  return findAllForAdmin(opts);
}

/** Fila del producto (cualquier estado), sin imágenes ni tamaños. */
export async function getProductRow(id: string): Promise<Product | null> {
  return findProductById(id);
}

/** Contadores del catálogo completo (publicados / borradores / archivados…). */
export async function countProductsAdmin() {
  return countProductsForAdmin();
}

/**
 * Cambia SOLO los campos que se mandan (edición rápida de la app: precio,
 * destacado, nombre…). No toca tamaños, colores ni fotos, a diferencia de
 * `updateProduct`, que reemplaza todo el set de tamaños.
 */
export async function patchProductFields(
  id: string,
  fields: Partial<NewProduct>,
): Promise<Product> {
  const row = await updateProductRow(id, fields);
  if (!row) throw new NotFoundError("Producto no encontrado");
  return row;
}

// --- Categorías (admin) ---

export async function listCategoriesAdmin(): Promise<CategoryWithCount[]> {
  return listCategoriesWithCount();
}

export async function getCategoryAdmin(id: string): Promise<Category | null> {
  return findCategoryById(id);
}

/**
 * Regla de subcategorías. Desde 2026-09-21 (pedido de Ale: "Figuras de
 * colección › Funko Pop › Superhéroes") NO hay límite de niveles: una
 * subcategoría puede tener subcategorías. Lo único prohibido es el ciclo: el
 * padre debe existir y no puede ser la propia categoría ni una que cuelgue de
 * ella (A dentro de B dentro de A dejaría el árbol sin raíz).
 */
async function assertValidParent(
  parentId: string | null | undefined,
  selfId?: string,
): Promise<void> {
  if (!parentId) return;
  if (selfId && parentId === selfId) {
    throw new ValidationError("Una categoría no puede ser su propio padre.");
  }
  const parent = await findCategoryById(parentId);
  if (!parent) throw new ValidationError("La categoría padre no existe.");
  if (selfId) {
    const all = await findCategories();
    if (isDescendantOf(all, parentId, selfId)) {
      throw new ValidationError(
        "Esa categoría está dentro de esta: elegí otra como padre (se armaría un ciclo).",
      );
    }
  }
}

export async function createCategory(input: CategoryInput): Promise<Category> {
  await assertValidParent(input.parentId);
  return insertCategory({
    name: input.name,
    slug: input.slug,
    icon: input.icon ?? null,
    color: input.color ?? null,
    sortOrder: input.sortOrder,
    parentId: input.parentId ?? null,
  });
}

export async function updateCategory(
  id: string,
  input: CategoryInput,
): Promise<Category> {
  await assertValidParent(input.parentId, id);
  const row = await updateCategoryRow(id, {
    name: input.name,
    slug: input.slug,
    icon: input.icon ?? null,
    color: input.color ?? null,
    sortOrder: input.sortOrder,
    parentId: input.parentId ?? null,
  });
  if (!row) throw new NotFoundError("Categoría no encontrada");
  return row;
}

/** Borra una categoría. Reglas: sin productos y sin subcategorías. */
export async function deleteCategory(id: string): Promise<void> {
  const count = await countProductsInCategory(id);
  if (count > 0) {
    throw new ValidationError(
      `No se puede borrar: la categoría tiene ${count} producto(s). Reasignalos primero.`,
    );
  }
  const children = await countChildCategories(id);
  if (children > 0) {
    throw new ValidationError(
      `No se puede borrar: tiene ${children} subcategoría(s). Borralas o reasignalas primero.`,
    );
  }
  await deleteCategoryRow(id);
}

/** Lista de ProductView por ids (favoritos del cliente). */
export async function listProductsByIds(ids: string[]): Promise<ProductView[]> {
  const { findByIds } = await import("../repository");
  const rows = await findByIds(ids);
  return rows.map(toProductView);
}

/** Variante (tamaño o combinación) elegible al cargar una venta manual. */
export type SaleVariant = {
  label: string;
  /** price_override del tamaño/combo (null = usar la base del producto). */
  price: number | null;
  /** Multicolor: gramos por color de ESTE tamaño/combo (para el stock). */
  colorGrams: Record<string, number>;
  /** Color único: peso de ESTE tamaño (para el stock). */
  weightGrams: number | null;
  /** Matriz tamaño × color: precio POR color de este tamaño. */
  colorPrices: Record<string, number>;
  /** Insumo de ESTE tamaño (vaso 1L ≠ vaso 500cc). Null = usa el del producto. */
  extrasCost: number | null;
};

export type ProductForSale = {
  id: string;
  name: string;
  price: number;
  material: string | null;
  weightGrams: number | null;
  printMinutes: number | null;
  /** Costo de insumos del producto por unidad (fallback de los tamaños). */
  extrasCost: number;
  colors: string[];
  colorMode: "single" | "multi";
  /** Columna reusada: en color único = PRECIO exacto por color; en multicolor
   * = GRAMOS por color (misma convención que el resto de la app). */
  colorPrices: Record<string, number>;
  variants: SaleVariant[];
  categoryName: string | null;
  /** Parches (null = no lleva): para sumarlos al cargar una venta a mano. */
  patches?: ProductPatches | null;
  /** Medidas y demora de la ficha: autocompletan la respuesta de una consulta. */
  dimensions?: string | null;
  productionTime?: string | null;
};

/** Productos publicados para el selector "cargar desde la tienda" de una venta
 * manual: autocompletan detalle, material, gramos, minutos y precio. Trae las
 * VARIANTES para elegir cuál se vendió (task #188: el chihuahua tiene 2
 * tamaños y antes se tomaba uno solo). */
export async function listProductsForSale(): Promise<ProductForSale[]> {
  const [rows, variantRows] = await Promise.all([
    findProductsForSale(),
    findVariantsForSale(),
  ]);
  const byProduct = new Map<string, SaleVariant[]>();
  for (const v of variantRows) {
    const list = byProduct.get(v.productId) ?? [];
    const price = v.priceOverride != null ? Number(v.priceOverride) : null;
    const weight = v.weightGrams != null ? Number(v.weightGrams) : null;
    list.push({
      label: v.label,
      price: price != null && price > 0 ? price : null,
      colorGrams: v.colorGrams ?? {},
      weightGrams: weight != null && weight > 0 ? weight : null,
      colorPrices: v.colorPrices ?? {},
      extrasCost: v.extrasCost != null ? Number(v.extrasCost) : null,
    });
    byProduct.set(v.productId, list);
  }
  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    price: Number(p.price),
    material: p.material,
    weightGrams: p.weightGrams,
    printMinutes: p.printTimeMinutes,
    extrasCost: p.extrasCost != null ? Number(p.extrasCost) : 0,
    colors: p.colors ?? [],
    colorMode: p.colorMode === "multi" ? "multi" : "single",
    colorPrices: p.colorPrices ?? {},
    variants: byProduct.get(p.id) ?? [],
    categoryName: p.categoryName,
    patches: p.patches ?? null,
    dimensions: p.dimensions,
    productionTime: p.productionTime,
  }));
}
