import { z } from "zod";
import type { ProductPatches } from "@/core/db/schema/products";

/**
 * Chops con parches (sugerencia de Agustín, 2026-12-12; aprobado por Ale el
 * 2026-12-14). Dos formas:
 *  - "included": el diseño ya trae sus parches; precio fijo y, si el cliente
 *    quiere sumar o sacar alguno, lo pide por WhatsApp.
 *  - "choice": el cliente marca dónde quiere parche (hasta 4: frente,
 *    izquierda, derecha, abajo) y se SUMA al precio el de esa cantidad.
 *
 * PURO: lo usan la página del producto, el carrito y el cobro del servidor,
 * así la pantalla y lo que se cobra no pueden divergir.
 */
export type { ProductPatches };

export const PATCH_PLACES = [
  "Frente",
  "Izquierda",
  "Derecha",
  "Abajo",
] as const;
export type PatchPlace = (typeof PATCH_PLACES)[number];

export const productPatchesSchema = z
  .discriminatedUnion("mode", [
    z.object({ mode: z.literal("included") }),
    z.object({
      mode: z.literal("choice"),
      prices: z
        .partialRecord(
          z.enum(["1", "2", "3", "4"]),
          z.coerce
            .number()
            .positive("El precio de los parches debe ser mayor a 0"),
        )
        .refine((p) => Object.keys(p).length > 0, {
          message: "Poné el precio de al menos una cantidad de parches",
        })
        // Seguidas desde 1 (1, 2, 3…): así el cliente nunca puede marcar una
        // cantidad que no se ofrece (Ale, 2026-12-14).
        .refine(
          (p) => {
            const n = Object.keys(p).length;
            return [1, 2, 3, 4]
              .slice(0, n)
              .every((k) => (p[String(k) as "1"] ?? 0) > 0);
          },
          {
            message:
              "Las cantidades de parches tienen que ir seguidas desde 1 (por ejemplo 1, 2 y 3; no 1 y 3)",
          },
        ),
      // Lista general de precios (0097): el servidor copia sus precios a
      // `prices`, recortados a `max`. Sin lista, los precios son del producto.
      listId: z.uuid().nullish(),
      max: z.coerce.number().int().min(1).max(4).nullish(),
    }),
  ])
  .nullable();

/** Precios de una lista general: nombre + lo que suma cada cantidad. */
export const patchListSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Poné el nombre de la lista (por ejemplo: Chop).")
    .max(60),
  prices: z
    .partialRecord(
      z.enum(["1", "2", "3", "4"]),
      z.coerce.number().positive("El precio debe ser mayor a 0"),
    )
    .refine((p) => Object.keys(p).length > 0, {
      message: "Poné el precio de al menos una cantidad de parches",
    })
    .refine(
      (p) => {
        const n = Object.keys(p).length;
        return [1, 2, 3, 4]
          .slice(0, n)
          .every((k) => (p[String(k) as "1"] ?? 0) > 0);
      },
      {
        message:
          "Las cantidades de parches tienen que ir seguidas desde 1 (por ejemplo 1, 2 y 3; no 1 y 3)",
      },
    ),
});

export type PatchListInput = z.infer<typeof patchListSchema>;

/**
 * Los precios que le tocan a un producto que usa una lista: las cantidades de
 * la lista, seguidas desde 1, hasta `max` (o todas si no se puso tope).
 */
export function pricesFromList(
  listPrices: Record<string, number | undefined>,
  max: number | null | undefined,
): Record<string, number> {
  const out: Record<string, number> = {};
  const top = Math.min(4, max && max > 0 ? Math.floor(max) : 4);
  for (let n = 1; n <= top; n++) {
    const price = listPrices[String(n)];
    if (!(price != null && price > 0)) break;
    out[String(n)] = price;
  }
  return out;
}

/** Lugares elegidos, ordenados y sin repetir. `null` si alguno no vale. */
export function normalizePatchPlaces(
  places: readonly string[] | null | undefined,
): PatchPlace[] | null {
  const set = new Set(places ?? []);
  for (const p of set) {
    if (!(PATCH_PLACES as readonly string[]).includes(p)) return null;
  }
  return PATCH_PLACES.filter((p) => set.has(p));
}

/** Cuánto se SUMA por esos parches (0 sin parches). `null` = esa cantidad no se ofrece. */
export function patchesExtra(
  config: ProductPatches | null | undefined,
  places: readonly string[] | null | undefined,
): number | null {
  const n = places?.length ?? 0;
  if (n === 0) return 0;
  if (config?.mode !== "choice") return null;
  const price = config.prices[String(n)];
  return price != null && price > 0 ? price : null;
}

/** Cantidades que se pueden elegir (las que tienen precio). */
export function patchCountsOffered(
  config: ProductPatches | null | undefined,
): number[] {
  if (config?.mode !== "choice") return [];
  return [1, 2, 3, 4].filter((n) => (config.prices[String(n)] ?? 0) > 0);
}

/** Texto para la línea del pedido ("Parches: Frente, Izquierda"). */
export function patchesLabel(
  config: ProductPatches | null | undefined,
  places: readonly string[] | null | undefined,
): string | null {
  if (config?.mode === "included") return "Con los parches del diseño";
  if (config?.mode === "choice") {
    return places && places.length > 0
      ? `Parches: ${places.join(", ")}`
      : "Sin parches";
  }
  return null;
}
