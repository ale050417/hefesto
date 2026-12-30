import { jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

// Listas generales de precios de parches (arreglo de Agustín, 2026-12-30):
// "Chop", "Porta latas", "Porta celular"… cada una con lo que se suma por 1,
// 2, 3 o 4 parches. El producto elige su lista y hasta cuántos parches lleva;
// al cambiar una lista se actualizan todos los productos que la usan (ver
// features/products/patch-lists.ts).
export const patchPriceLists = pgTable("patch_price_lists", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  /** Cantidad ("1".."4") → cuánto se suma al precio. Seguidas desde 1. */
  prices: jsonb("prices").$type<Record<string, number>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type PatchPriceListRow = typeof patchPriceLists.$inferSelect;
