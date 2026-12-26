import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { manualSales } from "./manual-sales";
import { profiles } from "./profiles";

// Consultas (pedido de Ale, 2026-11-17): atención al cliente (Antonella) carga
// lo que pide una persona; el operador responde con el precio y los datos, y
// de ahí sale armado el mensaje para mandarle al cliente. Si el cliente
// acepta, atención al cliente la marca confirmada.
// Los nombres (`createdByName`, `answeredByName`) son snapshots: la consulta
// se sigue entendiendo aunque la cuenta se borre.
/** Un producto más de la cotización (por UNIDAD, como el principal). */
export type InquiryExtraItem = {
  title: string;
  quantity: number;
  unitPrice: number;
  unitCost: number | null;
  filamentId: string | null;
  material: string | null;
  grams: number;
  printMinutes: number;
  // Propios de ESTE producto (arreglo de Agustín, 2026-12-22). Opcionales: las
  // cotizaciones de antes no los tienen.
  bulkPrice?: number | null;
  bulkFrom?: number | null;
  dimensions?: string | null;
  deliveryTime?: string | null;
  /** Pedido de este producto (pendiente de pago hasta que el cliente seña). */
  saleId: string | null;
};

export const inquiries = pgTable(
  "inquiries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerName: text("customer_name").notNull(),
    customerPhone: text("customer_phone"),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    quantity: integer("quantity").notNull().default(1),
    // Fotos de referencia (bucket de imágenes, prefijo consultas/).
    images: jsonb("images").$type<string[]>().notNull().default([]),
    // Adjuntos que no son fotos: audios, PDF, videos cortos.
    files: jsonb("files")
      .$type<Array<{ url: string; name: string; type: string }>>()
      .notNull()
      .default([]),
    // pending | answered | confirmed | cancelled
    status: text("status").notNull().default("pending"),
    // --- Respuesta del operador ---
    unitPrice: numeric("unit_price", { precision: 12, scale: 2 }),
    // Costo por unidad (de la calculadora): con esto se registra la venta al
    // confirmar, sin dejarla con costo 0.
    unitCost: numeric("unit_cost", { precision: 12, scale: 2 }),
    // Lo que cargó el operador en la calculadora (por UNIDAD): con esto se
    // costea la venta y se descuenta el filamento al confirmar. Sin FK al
    // filamento: si el carrete se borra queda el material como referencia.
    estFilamentId: uuid("est_filament_id"),
    estMaterial: text("est_material"),
    estGrams: numeric("est_grams", { precision: 10, scale: 2 }),
    estMinutes: integer("est_minutes"),
    bulkPrice: numeric("bulk_price", { precision: 12, scale: 2 }),
    bulkFrom: integer("bulk_from"),
    dimensions: text("dimensions"),
    colors: text("colors"),
    deliveryTime: text("delivery_time"),
    answerNote: text("answer_note"),
    // Mensaje final para el cliente (armado solo, editable por el operador).
    message: text("message"),
    answeredBy: uuid("answered_by").references(() => profiles.id, {
      onDelete: "set null",
    }),
    answeredByName: text("answered_by_name"),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    // Otros productos de la misma cotización (arreglo de Agustín, 2026-12-12),
    // cada uno con su pedido. El principal sigue en las columnas de arriba.
    extraItems: jsonb("extra_items")
      .$type<InquiryExtraItem[]>()
      .notNull()
      .default([]),
    // Venta que se creó sola al confirmar.
    saleId: uuid("sale_id").references(() => manualSales.id, {
      onDelete: "set null",
    }),
    createdBy: uuid("created_by").references(() => profiles.id, {
      onDelete: "set null",
    }),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      "inquiries_status_valid",
      sql`${t.status} IN ('pending', 'answered', 'confirmed', 'cancelled')`,
    ),
    check("inquiries_quantity_positive", sql`${t.quantity} > 0`),
    index("inquiries_status_idx").on(t.status, t.createdAt),
  ],
);
