import { describe, expect, it } from "vitest";
import {
  DEFAULT_QUOTE_DEFAULTS,
  buildQuoteText,
  depositAmount,
  dimensionLines,
  suggestQuoteTotal,
  parseColorList,
  pricesFromProduct,
} from "./build-quote";

describe("parseColorList", () => {
  it("separa por coma, punto y coma y salto de línea", () => {
    expect(parseColorList("Blanco, Verde Olivo; Negro\nRojo")).toEqual([
      "Blanco",
      "Verde Olivo",
      "Negro",
      "Rojo",
    ]);
  });

  it("ignora separadores sobrantes y espacios", () => {
    expect(parseColorList("  Blanco ;; , Negro ;  ")).toEqual([
      "Blanco",
      "Negro",
    ]);
    expect(parseColorList("")).toEqual([]);
    expect(parseColorList(null)).toEqual([]);
  });
});

describe("buildQuoteText", () => {
  it("arma el formato de referencia completo (llavero con escalón por cantidad)", () => {
    const text = buildQuoteText(
      {
        product: "Llavero APL",
        dimensions: ["Ancho: 5cm x 4cm", "Grosor: 2mm"],
        prices: [
          { label: "Precio (Por unidad)", amount: 2500, suffix: "c/u" },
          {
            label: "Precio (A partir de 10 unidades)",
            amount: 1200,
            suffix: "c/u",
          },
        ],
        colors: ["Blanco", "Verde Olivo", "Verde Militar"],
        depositPct: 50,
        depositText: DEFAULT_QUOTE_DEFAULTS.depositText,
        notes: DEFAULT_QUOTE_DEFAULTS.notes,
      },
      DEFAULT_QUOTE_DEFAULTS,
    );
    expect(text).toBe(
      [
        "📦 COTIZACIÓN — HEFESTO 3D",
        "",
        "PRODUCTO : Llavero APL",
        "",
        "📐 DIMENSIONES APROXIMADAS",
        "* Ancho: 5cm x 4cm",
        "* Grosor: 2mm",
        "",
        "❗ ¡IMPORTANTE! ACLARACIÓN ❗",
        "",
        "📌 Las dimensiones y el precio indicados corresponden a la cotización realizada y pueden variar si se modifica el diseño, tamaño, cantidad o características de la pieza.",
        "",
        "💰 PRECIO",
        "* Precio (Por unidad): $ 2.500 c/u",
        "* Precio (A partir de 10 unidades): $ 1.200 c/u",
        "",
        "COLORES CON SIMILITUD:",
        "* Blanco",
        "* Verde Olivo",
        "* Verde Militar",
        "",
        "💸 SEÑA: 50%",
        "La seña es necesaria para confirmar el encargo y comenzar con el trabajo.",
      ].join("\n"),
    );
  });

  it("usa la nota de medidas cuando van en la imagen y omite secciones vacías", () => {
    const text = buildQuoteText(
      {
        product: "Gafas de ciclope | X-men",
        dimensions: [],
        dimensionsNote: "En la imagen adjuntada.",
        prices: [{ label: "Precio", amount: 16000 }],
        colors: [],
        depositPct: null,
        depositText: "",
        notes: [],
      },
      DEFAULT_QUOTE_DEFAULTS,
    );
    expect(text).toContain(
      "📐 DIMENSIONES APROXIMADAS\nEn la imagen adjuntada.",
    );
    expect(text).toContain("* Precio: $ 16.000");
    expect(text).not.toContain("COLORES");
    expect(text).not.toContain("SEÑA");
    expect(text).not.toContain("ACLARACIÓN");
  });

  it("agrega el texto libre al final de la aclaración", () => {
    const text = buildQuoteText(
      {
        product: "X",
        dimensions: [],
        prices: [],
        colors: [],
        depositPct: 30,
        depositText: "Seña para empezar.",
        notes: ["Nota uno"],
        extra: "Entrega en 5 días.",
      },
      DEFAULT_QUOTE_DEFAULTS,
    );
    expect(text).toContain("💸 SEÑA: 30%\nSeña para empezar.");
    expect(text).toContain("📌 Nota uno\n\nEntrega en 5 días.");
    expect(text.indexOf("ACLARACIÓN")).toBeLessThan(text.indexOf("SEÑA"));
  });
});

describe("total y seña", () => {
  const base = {
    product: "Trofeo",
    dimensions: [],
    prices: [{ label: "Precio", amount: 8000 }],
    colors: [],
    notes: [],
  };

  it("con seña: el total y la seña van juntos bajo SEÑA, sin repetir el total en PRECIO", () => {
    const text = buildQuoteText(
      { ...base, total: 8000, depositPct: 50, depositText: "Seña." },
      DEFAULT_QUOTE_DEFAULTS,
    );
    expect(text).toContain("💰 PRECIO\n* Precio: $ 8.000");
    expect(text).toContain(
      "💸 SEÑA: 50%\n* Total: $ 8.000\n* Seña a pagar: $ 4.000\nSeña.",
    );
    expect(text.match(/Total/g)).toHaveLength(1);
  });

  it("sin seña: el total va en PRECIO", () => {
    const text = buildQuoteText(
      { ...base, total: 16000, quantity: 2, depositPct: null, depositText: "" },
      DEFAULT_QUOTE_DEFAULTS,
    );
    expect(text).toContain("* Precio: $ 8.000\n* Total (2 unidades): $ 16.000");
    expect(text).not.toContain("SEÑA");
  });

  it("sin total no muestra ni la seña en pesos", () => {
    const text = buildQuoteText(
      { ...base, total: null, depositPct: 50, depositText: "Seña." },
      DEFAULT_QUOTE_DEFAULTS,
    );
    expect(text).toContain("💸 SEÑA: 50%\nSeña.");
    expect(text).not.toContain("Seña a pagar");
  });

  it("la seña redondea a pesos enteros", () => {
    expect(depositAmount(2501, 50)).toBe(1251);
    expect(depositAmount(10000, 30)).toBe(3000);
  });
});

describe("suggestQuoteTotal", () => {
  const unit = { label: "Precio (Por unidad)", amount: 2500, suffix: "c/u" };
  const from10 = {
    label: "Precio (A partir de 10 unidades)",
    amount: 1200,
    suffix: "c/u",
  };
  const from50 = {
    label: "Precio (a partir de 50 unidades)",
    amount: 900,
    suffix: "c/u",
  };

  it("un solo precio: precio × cantidad", () => {
    expect(suggestQuoteTotal([{ label: "Precio", amount: 8000 }], 1)).toEqual({
      amount: 8000,
      label: "Precio",
    });
    expect(suggestQuoteTotal([unit], 4)).toEqual({
      amount: 10000,
      label: "Precio (Por unidad)",
    });
  });

  it("con escalones usa el más alto que la cantidad alcanza", () => {
    const prices = [unit, from50, from10];
    // No llega a 10: precio por unidad.
    expect(suggestQuoteTotal(prices, 9)?.amount).toBe(22500);
    // Justo 10 y entre 10 y 49: el escalón de 10.
    expect(suggestQuoteTotal(prices, 10)).toEqual({
      amount: 12000,
      label: "Precio (A partir de 10 unidades)",
    });
    expect(suggestQuoteTotal(prices, 49)?.amount).toBe(58800);
    // 50 o más: el de 50, aunque esté escrito en minúscula y antes en la lista.
    expect(suggestQuoteTotal(prices, 60)).toEqual({
      amount: 54000,
      label: "Precio (a partir de 50 unidades)",
    });
  });

  it("varios precios base (tamaños, colores) o ninguno: sin sugerencia", () => {
    expect(
      suggestQuoteTotal(
        [
          { label: "Precio (Chico)", amount: 800 },
          { label: "Precio (Grande)", amount: 1500 },
        ],
        2,
      ),
    ).toBeNull();
    expect(suggestQuoteTotal([], 3)).toBeNull();
    // Solo escalones, sin precio base: tampoco.
    expect(suggestQuoteTotal([from10], 12)).toBeNull();
    // Un precio en cero no cuenta como precio.
    expect(suggestQuoteTotal([{ label: "Precio", amount: 0 }], 1)).toBeNull();
  });

  it("una cantidad rara cuenta como 1", () => {
    expect(suggestQuoteTotal([unit], 0)?.amount).toBe(2500);
    expect(suggestQuoteTotal([unit], Number.NaN)?.amount).toBe(2500);
  });
});

describe("dimensionLines", () => {
  it("separa medidas por coma y nombra la medida suelta", () => {
    expect(dimensionLines("Alto: 9 cm, Ancho: 5 cm")).toEqual([
      "Alto: 9 cm",
      "Ancho: 5 cm",
    ]);
    expect(dimensionLines("10 × 8 × 12 cm")).toEqual([
      "Medidas: 10 × 8 × 12 cm",
    ]);
    expect(dimensionLines("")).toEqual([]);
  });
});

describe("pricesFromProduct", () => {
  it("prefiere tamaños, después colores, después el precio base (con oferta)", () => {
    expect(
      pricesFromProduct({
        price: 1000,
        variants: [
          { label: "Chico", price: 800 },
          { label: "Grande", price: 1500 },
        ],
      }),
    ).toEqual([
      { label: "Precio (Chico)", amount: 800 },
      { label: "Precio (Grande)", amount: 1500 },
    ]);
    expect(
      pricesFromProduct({
        price: 1000,
        colorPrices: { Rojo: 1000, Dorado: 1300 },
      }),
    ).toEqual([
      { label: "Precio (Rojo)", amount: 1000 },
      { label: "Precio (Dorado)", amount: 1300 },
    ]);
    expect(pricesFromProduct({ price: 1000, salePrice: 900 })).toEqual([
      { label: "Precio", amount: 900 },
    ]);
    expect(pricesFromProduct({ price: 0 })).toEqual([]);
  });
});
