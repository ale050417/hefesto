import { describe, expect, it } from "vitest";
import { CATALOG_PARAMS } from "../../../next.config";
import { productFilterSchema } from "./schemas";

describe("catálogo sin filtros servido desde la CDN", () => {
  it("next.config conoce todos los filtros: uno que falte no filtraría nada", () => {
    expect([...CATALOG_PARAMS].sort()).toEqual(
      Object.keys(productFilterSchema.shape).sort(),
    );
  });
});
