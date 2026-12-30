import { describe, expect, it } from "vitest";
import { esAnioNuevo, primerNombre } from "./anio-nuevo";

describe("saludo de Año Nuevo", () => {
  it("sale solo el 1 de enero de Argentina", () => {
    // 31/12 a las 23:59 de Argentina todavía no.
    expect(esAnioNuevo(new Date("2027-01-01T02:59:00Z"))).toBe(false);
    // 1/1 a las 00:00 de Argentina sí, y hasta las 23:59.
    expect(esAnioNuevo(new Date("2027-01-01T03:00:00Z"))).toBe(true);
    expect(esAnioNuevo(new Date("2027-01-02T02:59:00Z"))).toBe(true);
    // 2/1 ya no.
    expect(esAnioNuevo(new Date("2027-01-02T03:00:00Z"))).toBe(false);
    expect(esAnioNuevo(new Date("2026-12-29T15:00:00Z"))).toBe(false);
  });

  it("saluda por el primer nombre", () => {
    expect(primerNombre("agustin")).toBe("Agustin");
    expect(primerNombre("  Antonella  García ")).toBe("Antonella");
    expect(primerNombre(null)).toBe("");
    expect(primerNombre("alguien@correo.com")).toBe("");
  });
});
