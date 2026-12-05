import { describe, expect, it } from "vitest";
import {
  budgetStatus,
  costOfResponse,
  maxTokensFor,
  nextRenewalKey,
  periodStartKey,
} from "./pricing";

describe("costOfResponse", () => {
  it("cobra entrada, salida y caché al precio del modelo", () => {
    const c = costOfResponse("claude-opus-5-5", {
      input_tokens: 1_000_000,
      output_tokens: 1_000_000,
      cache_creation_input_tokens: 1_000_000,
      cache_read_input_tokens: 1_000_000,
    });
    // 4 + 20 + 5 (escritura de caché) + 0,20 (lectura)
    expect(c.costUsd).toBeCloseTo(29.2, 6);
  });

  it("Sonnet cuesta la mitad que Opus", () => {
    const u = { input_tokens: 10_000, output_tokens: 2_000 };
    expect(costOfResponse("claude-sonnet-5-5", u).costUsd).toBeCloseTo(0.04, 6);
    expect(costOfResponse("claude-opus-5-5", u).costUsd).toBeCloseTo(0.08, 6);
  });

  it("suma las búsquedas web a un centavo cada una", () => {
    const c = costOfResponse("claude-sonnet-5-5", {
      input_tokens: 0,
      output_tokens: 0,
      server_tool_use: { web_search_requests: 3 },
    });
    expect(c.webSearches).toBe(3);
    expect(c.costUsd).toBeCloseTo(0.03, 6);
  });

  it("si el pedido se derivó a otro modelo, cobra cada intento a su precio", () => {
    const c = costOfResponse("claude-opus-5-5", {
      // El `usage` de arriba describe solo el último intento: no se usa.
      input_tokens: 1000,
      output_tokens: 1000,
      iterations: [
        { model: "claude-opus-5-5", input_tokens: 1000, output_tokens: 0 },
        { model: "claude-opus-4-8", input_tokens: 1000, output_tokens: 1000 },
      ],
    });
    // 1000 × 4 + 1000 × 5 + 1000 × 25, por millón
    expect(c.costUsd).toBeCloseTo(0.034, 6);
    expect(c.inputTokens).toBe(2000);
  });

  it("un modelo desconocido se cobra al precio más caro", () => {
    const c = costOfResponse("claude-nuevo", { output_tokens: 1_000_000 });
    expect(c.costUsd).toBe(25);
  });
});

describe("maxTokensFor", () => {
  it("no deja que una respuesta se pase del saldo", () => {
    // USD 0,10 en Opus (USD 20 el millón de salida) = 5.000 tokens.
    expect(maxTokensFor("claude-opus-5-5", 0.1)).toBe(5000);
  });
  it("tiene piso y techo", () => {
    expect(maxTokensFor("claude-opus-5-5", 0.001)).toBe(1024);
    expect(maxTokensFor("claude-sonnet-5-5", 50)).toBe(64_000);
  });
});

describe("mes del saldo", () => {
  const at = (iso: string) => new Date(iso);

  it("arranca el día de renovación de este mes si ya pasó", () => {
    expect(periodStartKey(10, at("2026-12-15T15:00:00Z"))).toBe("2026-12-10");
    expect(nextRenewalKey(10, at("2026-12-15T15:00:00Z"))).toBe("2027-01-10");
  });

  it("si todavía no llegó, arranca el del mes pasado", () => {
    expect(periodStartKey(10, at("2026-12-05T15:00:00Z"))).toBe("2026-11-10");
    expect(periodStartKey(10, at("2027-01-05T15:00:00Z"))).toBe("2026-12-10");
    expect(nextRenewalKey(10, at("2026-12-05T15:00:00Z"))).toBe("2026-12-10");
  });

  it("usa la hora de Argentina, no UTC", () => {
    // 2026-12-10 01:00 UTC todavía es 9 de diciembre a las 22:00 en Argentina.
    expect(periodStartKey(10, at("2026-12-10T01:00:00Z"))).toBe("2026-11-10");
    expect(periodStartKey(10, at("2026-12-10T03:00:00Z"))).toBe("2026-12-10");
  });
});

describe("budgetStatus", () => {
  const now = new Date("2026-12-15T15:00:00Z");
  const base = { limitUsd: 50, renewalDay: 10, topupUsd: 0, topupPeriod: null };

  it("resta lo gastado y nunca da negativo", () => {
    expect(budgetStatus(base, 12.5, now).availableUsd).toBe(37.5);
    expect(budgetStatus(base, 60, now).availableUsd).toBe(0);
  });

  it("la recarga a mano vale solo para el mes en que se cargó", () => {
    const withTopup = { ...base, topupUsd: 20 };
    expect(
      budgetStatus({ ...withTopup, topupPeriod: "2026-12-10" }, 50, now)
        .availableUsd,
    ).toBe(20);
    expect(
      budgetStatus({ ...withTopup, topupPeriod: "2026-11-10" }, 50, now)
        .availableUsd,
    ).toBe(0);
  });
});
