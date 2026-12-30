import { describe, expect, it } from "vitest";
import {
  normalizePatchPlaces,
  patchCountsOffered,
  patchesExtra,
  patchesLabel,
  patchListSchema,
  pricesFromList,
  productPatchesSchema,
} from "./patches";

const choice = {
  mode: "choice" as const,
  prices: { "1": 2000, "2": 3500 },
};

describe("parches", () => {
  it("suma el precio de la cantidad elegida", () => {
    expect(patchesExtra(choice, [])).toBe(0);
    expect(patchesExtra(choice, ["Frente"])).toBe(2000);
    expect(patchesExtra(choice, ["Frente", "Abajo"])).toBe(3500);
    expect(patchesExtra(choice, ["Frente", "Abajo", "Derecha"])).toBeNull();
    expect(patchesExtra({ mode: "included" }, ["Frente"])).toBeNull();
    expect(patchesExtra(null, ["Frente"])).toBeNull();
  });
  it("normaliza lugares y rechaza los que no existen", () => {
    expect(normalizePatchPlaces(["Abajo", "Frente", "Frente"])).toEqual([
      "Frente",
      "Abajo",
    ]);
    expect(normalizePatchPlaces(["Atrás"])).toBeNull();
  });
  it("cantidades ofrecidas y etiqueta", () => {
    expect(patchCountsOffered(choice)).toEqual([1, 2]);
    expect(patchesLabel(choice, ["Frente"])).toBe("Parches: Frente");
    expect(patchesLabel({ mode: "included" }, null)).toBe(
      "Con los parches del diseño",
    );
    expect(patchesLabel(null, null)).toBeNull();
  });
  it("valida la configuración", () => {
    expect(
      productPatchesSchema.safeParse({ mode: "choice", prices: {} }).success,
    ).toBe(false);
    expect(
      productPatchesSchema.safeParse({ mode: "choice", prices: { "5": 1 } })
        .success,
    ).toBe(false);
    expect(productPatchesSchema.safeParse(null).success).toBe(true);
    expect(productPatchesSchema.safeParse(choice).success).toBe(true);
    expect(
      productPatchesSchema.safeParse({
        mode: "choice",
        prices: { "1": 1, "3": 2 },
      }).success,
    ).toBe(false);
  });
});

describe("listas generales de precios", () => {
  it("pricesFromList recorta la lista al tope del producto", () => {
    const lista = { "1": 2500, "2": 5000, "3": 7000, "4": 8500 };
    expect(pricesFromList(lista, 2)).toEqual({ "1": 2500, "2": 5000 });
    expect(pricesFromList(lista, null)).toEqual(lista);
    // Un tope mayor que la lista no inventa cantidades.
    expect(pricesFromList({ "1": 2500 }, 4)).toEqual({ "1": 2500 });
    // Se corta en el primer hueco: nunca queda una cantidad suelta.
    expect(pricesFromList({ "1": 2500, "3": 7000 }, 4)).toEqual({ "1": 2500 });
  });

  it("patchListSchema pide nombre y cantidades seguidas desde 1", () => {
    expect(
      patchListSchema.safeParse({
        name: "Chop",
        prices: { "1": 2500, "2": 5000 },
      }).success,
    ).toBe(true);
    expect(
      patchListSchema.safeParse({
        name: "Chop",
        prices: { "1": 2500, "3": 7000 },
      }).success,
    ).toBe(false);
    expect(
      patchListSchema.safeParse({ name: "", prices: { "1": 1 } }).success,
    ).toBe(false);
    expect(
      patchListSchema.safeParse({ name: "Chop", prices: {} }).success,
    ).toBe(false);
  });

  it("el producto puede guardar su lista y su tope", () => {
    const r = productPatchesSchema.safeParse({
      mode: "choice",
      prices: { "1": 2500 },
      listId: "11111111-1111-4111-8111-111111111111",
      max: 1,
    });
    expect(r.success).toBe(true);
    expect(
      productPatchesSchema.safeParse({
        mode: "choice",
        prices: { "1": 1 },
        max: 5,
      }).success,
    ).toBe(false);
  });
});
