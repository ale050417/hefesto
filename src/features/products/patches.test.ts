import { describe, expect, it } from "vitest";
import {
  normalizePatchPlaces,
  patchCountsOffered,
  patchesExtra,
  patchesLabel,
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
