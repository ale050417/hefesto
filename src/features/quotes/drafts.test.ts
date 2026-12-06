import { describe, expect, it } from "vitest";
import { DEFAULT_QUOTE_DEFAULTS, buildQuoteText } from "./build-quote";
import { draftFromProduct, draftFromSale } from "./drafts";

describe("draftFromSale", () => {
  it("una pieza repetida: precio por unidad, y el total cobrado con su seña", () => {
    const draft = draftFromSale(
      {
        label: "Llavero APL",
        total: 10000,
        colors: [],
        items: [
          {
            productName: "Llavero APL",
            variantLabel: null,
            color: "Blanco",
            quantity: 4,
            unitPrice: 2500,
          },
        ],
      },
      DEFAULT_QUOTE_DEFAULTS,
    );
    expect(draft.prices).toEqual([
      { label: "Precio (Por unidad)", amount: 2500, suffix: "c/u" },
    ]);
    expect(draft.quantity).toBe(4);
    expect(draft.total).toBe(10000);
    const text = buildQuoteText(draft, DEFAULT_QUOTE_DEFAULTS);
    expect(text).toContain(
      "💸 SEÑA: 50%\n* Total (4 unidades): $ 10.000\n* Seña a pagar: $ 5.000",
    );
  });

  it("varias piezas distintas: el total es el de la venta, no una cuenta", () => {
    const draft = draftFromSale(
      {
        label: "Pedido",
        total: 9500,
        colors: [],
        items: [
          {
            productName: "Llavero",
            variantLabel: null,
            color: null,
            quantity: 2,
            unitPrice: 2500,
          },
          {
            productName: "Maceta",
            variantLabel: null,
            color: null,
            quantity: 1,
            unitPrice: 4500,
          },
        ],
      },
      DEFAULT_QUOTE_DEFAULTS,
    );
    expect(draft.quantity).toBe(1);
    expect(draft.total).toBe(9500);
    expect(buildQuoteText(draft, DEFAULT_QUOTE_DEFAULTS)).toContain(
      "* Total: $ 9.500\n* Seña a pagar: $ 4.750",
    );
  });

  it("sin total cargado no inventa uno", () => {
    const draft = draftFromSale(
      { label: "Venta", total: 0, colors: [] },
      DEFAULT_QUOTE_DEFAULTS,
    );
    expect(draft.total).toBeNull();
    expect(buildQuoteText(draft, DEFAULT_QUOTE_DEFAULTS)).not.toContain(
      "Seña a pagar",
    );
  });
});

describe("draftFromProduct", () => {
  it("multicolor: los gramos por color NO salen como precios", () => {
    // Arreglo de Agustín (2026-11-17): al reabrir un producto multicolor la
    // cotización decía "Precio (Rojo): $ 49, Precio (Negro): $ 36…", que eran
    // los gramos de cada color.
    const draft = draftFromProduct(
      {
        name: "Pokemon Legendario | Groudon",
        price: 14300,
        colors: ["Rojo", "Negro", "Blanco"],
        colorMode: "multi",
        colorPrices: { Rojo: 49, Negro: 36, Blanco: 17 },
      },
      DEFAULT_QUOTE_DEFAULTS,
    );
    expect(draft.prices).toEqual([{ label: "Precio", amount: 14300 }]);
    expect(draft.colors).toEqual(["Rojo", "Negro", "Blanco"]);
  });

  it("un color a elección: el precio propio de cada color sí se muestra", () => {
    const draft = draftFromProduct(
      {
        name: "Maceta",
        price: 1000,
        colorMode: "single",
        colorPrices: { Rojo: 1000, Dorado: 1300 },
      },
      DEFAULT_QUOTE_DEFAULTS,
    );
    expect(draft.prices).toEqual([
      { label: "Precio (Rojo)", amount: 1000 },
      { label: "Precio (Dorado)", amount: 1300 },
    ]);
  });
});
