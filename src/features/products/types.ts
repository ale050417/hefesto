import type { ProductPatches } from "@/core/db/schema/products";
import type {
  categories,
  productImages,
  productVariants,
  products,
} from "@/core/db/schema";

// Tipos inferidos del schema de Drizzle: fuente única de verdad.
export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
export type Category = typeof categories.$inferSelect;
export type ProductImage = typeof productImages.$inferSelect;
export type ProductVariant = typeof productVariants.$inferSelect;
export type ProductStatus = Product["status"];

// Producto con todo lo necesario para listarlo o mostrar su detalle.
export type ProductWithRelations = Product & {
  category: Category | null;
  images: ProductImage[];
  variants: ProductVariant[];
};

// --- DTOs de vista: datos ya calculados para la UI (Cap. 9) ---

export type ProductView = {
  id: string;
  name: string;
  slug: string;
  price: number;
  salePrice: number | null;
  effectivePrice: number;
  isOnSale: boolean;
  discountPercent: number | null;
  hasVariants: boolean;
  /**
   * Precio REAL más barato que un cliente puede pagar (recorre tamaños ×
   * colores con la misma función que cobra el servidor). Es el que va en la
   * tarjeta: `price` a secas puede ser un número que nadie puede comprar.
   */
  displayPrice: number;
  /** Hay más de un precio posible → la tarjeta muestra "desde". */
  priceFrom: boolean;
  /** La oferta AFECTA de verdad al precio mostrado (si no, ni badge ni tachado). */
  saleApplies: boolean;
  /**
   * El cliente TIENE que elegir algo (tamaño y/o color) antes de comprar. Los
   * atajos tipo "Agregar" de favoritos no pueden saltearlo: sin esa elección el
   * pedido se rechaza (y el precio que se cobraría no sería el correcto).
   */
  needsChoice: boolean;
  /**
   * Color que lleva la línea del carrito cuando NO hay nada que elegir: en
   * multicolor, la combinación fija ("Blanco + Negro"); si no, null. Así agregar
   * desde la tarjeta o desde favoritos guarda lo MISMO que agregar desde la
   * página del producto (y la columna Color del panel no queda vacía).
   */
  lineColor: string | null;
  isNew: boolean;
  isFeatured: boolean;
  material: string | null;
  categoryId: string | null;
  category: { name: string; slug: string } | null;
  primaryImage: {
    url: string;
    alt: string;
    position: string;
    scale: number;
  } | null;
};

export type ProductDetailView = ProductView & {
  description: string | null;
  printTimeMinutes: number | null;
  weightGrams: number | null;
  dimensions: string | null;
  colorMode: "single" | "multi";
  colors: string[];
  colorPrices: Record<string, number>;
  /** Parches (chops): null = no maneja parches. */
  patches: ProductPatches | null;
  layerHeight: string | null;
  infillPercent: number | null;
  productionTime: string | null;
  images: {
    url: string;
    alt: string;
    position: string;
    scale: number;
    /** Imagen por color: al elegir ese color, la galería salta a esta foto. */
    color: string | null;
  }[];
  variants: {
    id: string;
    label: string;
    price: number | null;
    /** Matriz tamaño × color: precio del color DENTRO de este tamaño. */
    colorPrices: Record<string, number>;
  }[];
};

export type CatalogPage = {
  items: ProductView[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type HomeData = {
  featured: ProductView[];
  latest: ProductView[];
  onSale: ProductView[];
  categories: CategoryWithCount[];
};

export type NewProductImage = typeof productImages.$inferInsert;

export type AdminProductRow = {
  id: string;
  name: string;
  slug: string;
  status: ProductStatus;
  price: number;
  salePrice: number | null;
  material: string | null;
  isNew: boolean;
  categoryId: string | null;
  categoryName: string | null;
  primaryImage: string | null;
};

export type AdminProductPage = {
  items: AdminProductRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type NewCategory = typeof categories.$inferInsert;
export type CategoryWithCount = Category & { productCount: number };
