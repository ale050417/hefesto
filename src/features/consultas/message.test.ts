import { describe, expect, it } from "vitest";
import { DEFAULT_QUOTE_DEFAULTS } from "@/features/quotes/build-quote";
import { buildInquiryMessage } from "./message";

describe("buildInquiryMessage", () => {
  it("una unidad: precio simple, sin c/u; total y seña (la mitad) para saber cuánto señar", () => {
    const text = buildInquiryMessage(
      { title: "Llavero APL", quantity: 1, unitPrice: 2500 },
      DEFAULT_QUOTE_DEFAULTS,
    );
    expect(text).toContain("PRODUCTO : Llavero APL");
    expect(text).toContain("* Precio: $ 2.500");
    expect(text).not.toContain("c/u");
    expect(text).toContain(
      "💸 SEÑA: 50%\n* Total: $ 2.500\n* Seña a pagar: $ 1.250\n",
    );
    expect(text.match(/Total/g)).toHaveLength(1);
  });

  it("la seña se calcula sobre el total ya multiplicado por la cantidad", () => {
    const text = buildInquiryMessage(
      { title: "Llavero APL", quantity: 3, unitPrice: 2501 },
      DEFAULT_QUOTE_DEFAULTS,
    );
    // 2.501 × 3 = 7.503 → seña del 50% = 3.751,5 → redondea a 3.752.
    expect(text).toContain("* Total (3 unidades): $ 7.503");
    expect(text).toContain("* Seña a pagar: $ 3.752");
  });

  it("varias unidades: precio por unidad, total y precio por cantidad", () => {
    const text = buildInquiryMessage(
      {
        title: "Llavero APL",
        quantity: 4,
        unitPrice: 2500,
        bulkPrice: 1200,
        bulkFrom: 10,
        dimensions: "5 x 4 cm",
        colors: "Blanco; Negro",
        deliveryTime: "3 a 5 días hábiles",
        note: "Incluye argolla.",
      },
      DEFAULT_QUOTE_DEFAULTS,
    );
    expect(text).toContain("PRODUCTO : Llavero APL (x4)");
    expect(text).toContain("* Precio (Por unidad): $ 2.500 c/u");
    expect(text).toContain("* Total (4 unidades): $ 10.000");
    expect(text).toContain("* Precio (A partir de 10 unidades): $ 1.200 c/u");
    expect(text).toContain("* Medidas: 5 x 4 cm");
    expect(text).toContain("* Blanco\n* Negro");
    expect(text).toContain("⏱ DEMORA ESTIMADA: 3 a 5 días hábiles");
    expect(text).toContain("Incluye argolla.");
  });
});

describe("mensaje con varios productos", () => {
  it("un renglón por producto y el total de todo", () => {
    const text = buildInquiryMessage(
      {
        title: "Chop",
        quantity: 1,
        unitPrice: 10000,
        extraItems: [{ title: "Pokémon", quantity: 3, unitPrice: 2000 }],
      },
      DEFAULT_QUOTE_DEFAULTS,
    );
    expect(text).toContain("PRODUCTO : Chop + Pokémon (x3)");
    expect(text).toContain("* Pokémon (x3): $");
    expect(text).toMatch(/Total: \$\s?16\.000/);
  });

  it("cada producto lleva su precio por mayor, sus medidas y su demora", () => {
    const text = buildInquiryMessage(
      {
        title: "Llavero",
        quantity: 20,
        unitPrice: 2500,
        bulkPrice: 1950,
        bulkFrom: 10,
        dimensions: "6,5 x 6,2 cm",
        deliveryTime: "2 a 4 días",
        extraItems: [
          {
            title: "Figura",
            quantity: 1,
            unitPrice: 9000,
            bulkPrice: 7000,
            bulkFrom: 5,
            dimensions: "Alto: 15 cm",
            deliveryTime: "7 días",
          },
          { title: "Imán", quantity: 1, unitPrice: 800 },
        ],
      },
      DEFAULT_QUOTE_DEFAULTS,
    );
    expect(text).toContain("* Llavero (A partir de 10 unidades): $ 1.950 c/u");
    expect(text).toContain("* Figura (A partir de 5 unidades): $ 7.000 c/u");
    expect(text).toContain("* Llavero: 6,5 x 6,2 cm\n* Figura: Alto: 15 cm");
    expect(text).toContain(
      "⏱ DEMORA ESTIMADA\n* Llavero: 2 a 4 días\n* Figura: 7 días",
    );
    // Sin datos propios no se inventa ningún renglón.
    expect(text).not.toContain("Imán: \n");
    expect(text).toMatch(/Total: \$\s?59\.800/);
  });
});
