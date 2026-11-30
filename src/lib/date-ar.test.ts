import { describe, expect, it } from "vitest";
import { dayKeyAr } from "./date-ar";

describe("dayKeyAr", () => {
  it("a las 22:30 de Argentina sigue siendo el mismo día", () => {
    // 2026-11-30 22:30 -03 = 2026-12-01 01:30 UTC
    expect(dayKeyAr(new Date("2026-12-01T01:30:00Z"))).toBe("2026-11-30");
  });
  it("a la mañana coincide con UTC", () => {
    expect(dayKeyAr(new Date("2026-12-01T12:00:00Z"))).toBe("2026-12-01");
  });
});

import { startOfDayAr, startOfMonthAr, startOfNextMonthAr } from "./date-ar";

describe("cortes en hora de Argentina", () => {
  const now = new Date("2026-12-01T01:30:00Z"); // 30/11 22:30 en AR
  it("hoy arranca a las 00:00 -03", () => {
    expect(startOfDayAr(0, now).toISOString()).toBe("2026-11-30T03:00:00.000Z");
    expect(startOfDayAr(6, now).toISOString()).toBe("2026-11-24T03:00:00.000Z");
  });
  it("el mes es noviembre, no diciembre", () => {
    expect(startOfMonthAr(now).toISOString()).toBe("2026-11-01T03:00:00.000Z");
    expect(startOfNextMonthAr(now).toISOString()).toBe(
      "2026-12-01T03:00:00.000Z",
    );
    expect(
      startOfNextMonthAr(new Date("2026-12-15T12:00:00Z")).toISOString(),
    ).toBe("2027-01-01T03:00:00.000Z");
  });
});
