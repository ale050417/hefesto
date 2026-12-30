import { z } from "zod";
import type { ManualSaleApiInput } from "./sale-catalog";

/**
 * Pedido de catálogo (pedido de Ale, 2026-12-29): un cliente quiere algo que
 * ya está publicado y atención al cliente lo carga en dos pasos, sin abrir
 * una consulta ni pasar por la calculadora. Elige el producto (tamaño, color,
 * parches, cantidad), pone el nombre del cliente y el pedido queda en
 * "pendiente de pago" al precio de la tienda.
 *
 * No es un flujo nuevo de plata: se traduce a la MISMA entrada que la carga
 * de ventas de la app (`manualSaleApiSchema`) y sigue por `buildManualSaleInput`
 * y `registerManualSale`. El precio nunca viaja desde el navegador: lo pone
 * el servidor con el catálogo.
 */
export const catalogOrderSchema = z.object({
  customerName: z
    .string()
    .trim()
    .min(1, "Ingresá el nombre del cliente.")
    .max(120),
  /** Aclaración libre (cómo lo retira, para cuándo…): va al detalle. */
  note: z.string().trim().max(160).nullish(),
  paymentMethod: z.enum(["transfer", "mercadopago", "cash"]),
  items: z
    .array(
      z.object({
        productId: z.uuid(),
        variantLabel: z.string().trim().max(120).nullish(),
        color: z.string().trim().max(80).nullish(),
        patches: z.array(z.string().max(20)).max(4).nullish(),
        quantity: z.coerce
          .number()
          .int("La cantidad debe ser un número entero.")
          .min(1, "La cantidad mínima es 1.")
          .max(9999),
      }),
    )
    .min(1, "Elegí al menos un producto.")
    .max(100, "Demasiados productos en un solo pedido."),
});

export type CatalogOrderInput = z.infer<typeof catalogOrderSchema>;

/** El pedido de catálogo como venta de la app: hoy, pendiente de pago. */
export function catalogOrderToSale(
  input: CatalogOrderInput,
  today: string,
): ManualSaleApiInput {
  return {
    saleDate: today,
    customerName: input.customerName,
    paymentMethod: input.paymentMethod,
    status: "pending_payment",
    // Sin `unitPrice` ni `unitCost`: precio de la tienda y costo del filamento.
    items: input.items.map((i) => ({
      productId: i.productId,
      variantLabel: i.variantLabel || null,
      color: i.color || null,
      patches: i.patches?.length ? i.patches : null,
      quantity: i.quantity,
    })),
  };
}

/** Detalle del pedido: lo que arma el servidor más la aclaración. */
export function catalogOrderDetail(
  auto: string,
  note: string | null | undefined,
): string {
  const n = (note ?? "").trim();
  return (n ? `${auto} — ${n}` : auto).slice(0, 300);
}

/**
 * Un producto sin carrete ni gramos no se puede costear solo: en la carga
 * completa el operador pone el costo a mano; acá se avisa a quién pedírselo.
 */
export function catalogOrderMessage(message: string): string {
  const m = /^Cargá el costo de («.+?»)/.exec(message);
  return m
    ? `${m[1]} no tiene carrete ni gramos cargados en su ficha, así que no se puede costear solo. Pedile al operador que lo cargue desde «Cargar venta».`
    : message;
}
