import { describe, expect, it } from "vitest";
import { isArchivedSale } from "./archive";

const NOW = new Date("2026-12-21T12:00:00.000Z").getTime();
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000);

describe("isArchivedSale", () => {
  it("archiva lo que lleva más de 30 días sin pagar", () => {
    const sale = (d: number) => ({
      status: "pending_payment" as const,
      createdAt: daysAgo(d),
    });
    expect(isArchivedSale(sale(31), NOW)).toBe(true);
    expect(isArchivedSale(sale(30), NOW)).toBe(false);
    expect(isArchivedSale(sale(1), NOW)).toBe(false);
  });

  it("una venta pagada, entregada o cancelada nunca se archiva", () => {
    for (const status of ["confirmed", "delivered", "cancelled"] as const) {
      expect(isArchivedSale({ status, createdAt: daysAgo(200) }, NOW)).toBe(
        false,
      );
    }
  });
});
