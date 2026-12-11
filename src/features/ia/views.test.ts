import { describe, expect, it } from "vitest";
import { DEFAULT_EFFORT, DEFAULT_MODEL } from "./pricing";
import { turnSchema } from "./schemas";
import { chatSettings, iaErrorCode, toMessageView } from "./views";

describe("toMessageView", () => {
  it("pasa el costo guardado como texto a número", () => {
    const view = toMessageView({
      role: "assistant",
      body: "Listo",
      files: [{ id: "file_abc", name: "ventas.xlsx" }],
      costUsd: "0.012300",
      model: "claude-sonnet-5-5",
      effort: "medium",
    });
    expect(view).toEqual({
      role: "assistant",
      body: "Listo",
      files: [{ id: "file_abc", name: "ventas.xlsx" }],
      costUsd: 0.0123,
      model: "claude-sonnet-5-5",
      effort: "medium",
    });
  });

  it("el mensaje de la persona no tiene costo", () => {
    const view = toMessageView({
      role: "user",
      body: "Hola",
      files: [],
      costUsd: null,
      model: null,
      effort: null,
    });
    expect(view.role).toBe("user");
    expect(view.costUsd).toBeNull();
  });

  it("no deja pasar campos de más de los archivos", () => {
    const view = toMessageView({
      role: "assistant",
      body: "",
      files: [{ id: "file_1", name: "a.pdf", secreto: "x" } as never],
      costUsd: 0,
      model: null,
      effort: null,
    });
    expect(view.files).toEqual([{ id: "file_1", name: "a.pdf" }]);
    expect(view.costUsd).toBe(0);
  });
});

describe("chatSettings", () => {
  it("conversación nueva: los de siempre", () => {
    expect(chatSettings(null)).toEqual({
      model: DEFAULT_MODEL,
      effort: DEFAULT_EFFORT,
    });
  });

  it("sigue con lo último que usó la conversación", () => {
    expect(chatSettings({ model: "claude-opus-5-5", effort: "high" })).toEqual({
      model: "claude-opus-5-5",
      effort: "high",
    });
  });

  it("un modelo o esfuerzo que ya no existe vuelve al de siempre", () => {
    expect(chatSettings({ model: "claude-viejo", effort: "enorme" })).toEqual({
      model: DEFAULT_MODEL,
      effort: DEFAULT_EFFORT,
    });
  });
});

describe("iaErrorCode", () => {
  it("traduce el estado del panel web al código de la app", () => {
    expect(iaErrorCode(400)).toBe("invalid");
    expect(iaErrorCode(413)).toBe("invalid");
    expect(iaErrorCode(403)).toBe("forbidden");
    expect(iaErrorCode(404)).toBe("not_found");
    expect(iaErrorCode(429)).toBe("rate_limited");
    expect(iaErrorCode(501)).toBe("unavailable");
    expect(iaErrorCode(502)).toBe("unavailable");
    expect(iaErrorCode(500)).toBe("internal");
  });
});

describe("turnSchema", () => {
  const base = {
    chatId: null,
    text: "Hola",
    model: "claude-sonnet-5-5",
    effort: "medium",
    files: [],
  };

  it("acepta un mensaje común", () => {
    expect(turnSchema.safeParse(base).success).toBe(true);
  });

  it("rechaza un modelo desconocido y un id de archivo raro", () => {
    expect(turnSchema.safeParse({ ...base, model: "gpt" }).success).toBe(false);
    expect(
      turnSchema.safeParse({
        ...base,
        files: [{ id: "../etc", name: "a", mime: "text/plain" }],
      }).success,
    ).toBe(false);
  });

  it("no deja pasar más de 5 archivos", () => {
    const files = Array.from({ length: 6 }, (_, i) => ({
      id: `file_${i}`,
      name: "a.txt",
      mime: "text/plain",
    }));
    expect(turnSchema.safeParse({ ...base, files }).success).toBe(false);
  });
});
