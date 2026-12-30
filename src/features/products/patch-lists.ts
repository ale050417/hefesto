import { asc, eq, sql } from "drizzle-orm";
import { db } from "@/core/db";
import { patchPriceLists, products } from "@/core/db/schema";
import { ValidationError } from "@/core/errors";
import {
  pricesFromList,
  type PatchListInput,
  type ProductPatches,
} from "./patches";

/**
 * Listas generales de precios de parches (arreglo de Agustín, 2026-12-30:
 * "establecer precios generales para cada cosa que lleve parches y que se
 * cambie en un solo lugar").
 *
 * El producto que usa una lista guarda `listId` + `max` y una COPIA de los
 * precios en `patches.prices`. La tienda, el carrito, el cobro y la app leen
 * esa copia como siempre: no cambió ningún lector. Lo que cambia es quién la
 * escribe: al guardar el producto y al cambiar la lista, la copia la pone el
 * servidor desde la lista.
 */

export type PatchList = {
  id: string;
  name: string;
  prices: Record<string, number>;
  /** Cuántos productos la usan (para avisar antes de cambiarla o borrarla). */
  productCount: number;
};

export async function listPatchLists(): Promise<PatchList[]> {
  const [lists, counts] = await Promise.all([
    db.select().from(patchPriceLists).orderBy(asc(patchPriceLists.name)),
    db
      .select({
        listId: sql<string>`${products.patches}->>'listId'`,
        n: sql<number>`count(*)::int`,
      })
      .from(products)
      .where(sql`${products.patches}->>'listId' is not null`)
      .groupBy(sql`${products.patches}->>'listId'`),
  ]);
  const byList = new Map(counts.map((c) => [c.listId, c.n]));
  return lists.map((l) => ({
    id: l.id,
    name: l.name,
    prices: l.prices,
    productCount: byList.get(l.id) ?? 0,
  }));
}

/**
 * Los parches tal como se guardan: si el producto usa una lista, sus precios
 * son los de la lista recortados al tope del producto (lo que haya mandado el
 * formulario en `prices` se ignora).
 */
export async function resolveProductPatches<
  T extends
    | {
        mode: "choice";
        prices: Record<string, number | undefined>;
        listId?: string | null;
        max?: number | null;
      }
    | { mode: "included" }
    | null
    | undefined,
>(patches: T): Promise<T> {
  if (!patches || patches.mode !== "choice" || !patches.listId) return patches;
  const [list] = await db
    .select()
    .from(patchPriceLists)
    .where(eq(patchPriceLists.id, patches.listId))
    .limit(1);
  if (!list) {
    throw new ValidationError(
      "Esa lista de precios de parches ya no existe. Elegí otra.",
    );
  }
  const prices = pricesFromList(list.prices, patches.max);
  if (Object.keys(prices).length === 0) {
    throw new ValidationError(
      `La lista «${list.name}» no tiene precios cargados.`,
    );
  }
  return { ...patches, prices };
}

const isUniqueViolation = (e: unknown) =>
  typeof e === "object" &&
  e !== null &&
  ((e as { code?: string }).code === "23505" ||
    (e as { cause?: { code?: string } }).cause?.code === "23505");

/**
 * Crea o cambia una lista. Al cambiarla, reescribe los precios de TODOS los
 * productos que la usan (cada uno con su tope). Devuelve cuántos tocó: quien
 * llama tiene que vencer la caché de la tienda si hubo alguno.
 */
export async function savePatchList(
  id: string | null,
  input: PatchListInput,
): Promise<{ list: PatchList; updatedProducts: number }> {
  const prices = pricesFromList(input.prices, 4);
  try {
    return await db.transaction(async (tx) => {
      const [row] = id
        ? await tx
            .update(patchPriceLists)
            .set({ name: input.name, prices, updatedAt: new Date() })
            .where(eq(patchPriceLists.id, id))
            .returning()
        : await tx
            .insert(patchPriceLists)
            .values({ name: input.name, prices })
            .returning();
      if (!row) throw new ValidationError("Esa lista ya no existe.");

      const using = await tx
        .select({ id: products.id, patches: products.patches })
        .from(products)
        .where(sql`${products.patches}->>'listId' = ${row.id}`);
      for (const p of using) {
        if (p.patches?.mode !== "choice") continue;
        const next: ProductPatches = {
          ...p.patches,
          prices: pricesFromList(prices, p.patches.max),
        };
        await tx
          .update(products)
          .set({ patches: next })
          .where(eq(products.id, p.id));
      }
      return {
        list: {
          id: row.id,
          name: row.name,
          prices: row.prices,
          productCount: using.length,
        },
        updatedProducts: using.length,
      };
    });
  } catch (e) {
    if (isUniqueViolation(e)) {
      throw new ValidationError("Ya hay una lista con ese nombre.");
    }
    throw e;
  }
}

/**
 * Borra una lista. Los productos que la usaban NO pierden sus parches: se
 * quedan con los precios que tenían, ahora como propios.
 */
export async function deletePatchList(id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const using = await tx
      .select({ id: products.id, patches: products.patches })
      .from(products)
      .where(sql`${products.patches}->>'listId' = ${id}`);
    for (const p of using) {
      if (p.patches?.mode !== "choice") continue;
      await tx
        .update(products)
        .set({ patches: { mode: "choice", prices: p.patches.prices } })
        .where(eq(products.id, p.id));
    }
    await tx.delete(patchPriceLists).where(eq(patchPriceLists.id, id));
  });
}
