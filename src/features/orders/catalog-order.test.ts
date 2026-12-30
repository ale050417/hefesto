import { describe, expect, it } from "vitest";
import {
  catalogOrderDetail,
  catalogOrderMessage,
  catalogOrderSchema,
  catalogOrderToSale,
} from "./catalog-order";
import { manualSaleApiSchema } from "./sale-catalog";

const P = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("pedido de catálogo", () => {
  it("pide cliente y al menos un producto", () => {
    expect(
      catalogOrderSchema.safeParse({
        customerName: " ",
        paymentMethod: "transfer",
        items: [{ productId: P, quantity: 1 }],
      }).success,
    ).toBe(false);
    expect(
      catalogOrderSchema.safeParse({
        customerName: "Juan",
        paymentMethod: "transfer",
        items: [],
      }).success,
    ).toBe(false);
  });

  it("se traduce a una venta de hoy, pendiente de pago y sin precio propio", () => {
    const order = catalogOrderSchema.parse({
      customerName: " Juan Pérez ",
      paymentMethod: "cash",
      items: [
        {
          productId: P,
          variantLabel: "1 Litro",
          color: "",
          patches: ["Frente"],
          quantity: "2",
        },
      ],
    });
    const sale = catalogOrderToSale(order, "2026-12-29");
    expect(sale).toEqual({
      saleDate: "2026-12-29",
      customerName: "Juan Pérez",
      paymentMethod: "cash",
      status: "pending_payment",
      items: [
        {
          productId: P,
          variantLabel: "1 Litro",
          color: null,
          patches: ["Frente"],
          quantity: 2,
        },
      ],
    });
    // Es una entrada válida de la misma API que usa la app.
    expect(manualSaleApiSchema.safeParse(sale).success).toBe(true);
    // El precio lo pone el servidor: nunca viaja desde el navegador.
    expect(sale.items[0]).not.toHaveProperty("unitPrice");
  });

  it("la aclaración va al final del detalle", () => {
    expect(catalogOrderDetail("Chop · 1 Litro", " retira el viernes ")).toBe(
      "Chop · 1 Litro — retira el viernes",
    );
    expect(catalogOrderDetail("Chop", null)).toBe("Chop");
  });

  it("producto sin carrete: dice a quién pedírselo", () => {
    expect(
      catalogOrderMessage(
        "Cargá el costo de «Tienda mágica» (no tiene carrete ni gramos para calcularlo). Si no tuvo costo, poné 0.",
      ),
    ).toContain("«Tienda mágica» no tiene carrete");
    expect(catalogOrderMessage("Otro error.")).toBe("Otro error.");
  });
});
