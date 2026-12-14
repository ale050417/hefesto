import { describe, expect, it } from "vitest";
import { buildVariantsCandidate } from "./admin-api";
import { productInputSchema } from "./schemas";
import type { Product } from "./types";

const product = {
  id: "p1",
  name: "Vaso",
  slug: "vaso",
  description: null,
  categoryId: "3f0b1c3e-6a1d-4e7a-9c55-1a2b3c4d5e6f",
  price: "5000",
  salePrice: null,
  material: "PLA",
  printTimeMinutes: 60,
  weightGrams: 50,
  dimensions: null,
  layerHeight: null,
  infillPercent: null,
  productionTime: null,
  extrasCost: "300",
  isFeatured: false,
  colorMode: "single",
  colors: ["Rojo"],
  colorPrices: {},
} as unknown as Product;

const saved = [
  {
    label: "1L",
    priceOverride: "8000",
    colorGrams: null,
    weightGrams: null,
    colorPrices: null,
    extrasCost: "900",
  },
];

describe("buildVariantsCandidate", () => {
  it("reemplaza colores y tamaños y conserva el resto", () => {
    const c = buildVariantsCandidate(product, saved, {
      colors: ["Rojo", "Azul"],
      colorPrices: { Azul: 5500 },
      variants: [
        { label: "1l", price: 8500 },
        { label: "500cc", price: 6000 },
      ],
    });
    const r = productInputSchema.parse(c);
    expect(r.name).toBe("Vaso");
    expect(r.colors).toEqual(["Rojo", "Azul"]);
    expect(r.variants[0]).toMatchObject({
      label: "1l",
      price: 8500,
      extrasCost: 900,
    });
    expect(r.variants[1]?.extrasCost).toBeNull();
    expect(r.extrasCost).toBe(300);
  });

  it("sin variants en el body conserva los guardados", () => {
    const r = productInputSchema.parse(
      buildVariantsCandidate(product, saved, { colorMode: "multi" }),
    );
    expect(r.colorMode).toBe("multi");
    expect(r.variants).toHaveLength(1);
  });

  it("rechaza tamaños repetidos", () => {
    const c = buildVariantsCandidate(product, saved, {
      variants: [{ label: "A" }, { label: "a" }],
    });
    expect(productInputSchema.safeParse(c).success).toBe(false);
  });
});
