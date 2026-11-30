import { describe, expect, it } from "vitest";
import { safeInternalPath } from "./safe-redirect";

describe("safeInternalPath", () => {
  it("deja pasar rutas internas", () => {
    expect(safeInternalPath("/cuenta/pedidos?x=1")).toBe("/cuenta/pedidos?x=1");
  });
  it.each([
    "//evil.com",
    "/\\evil.com",
    "https://evil.com",
    "/\t/evil.com",
    "",
    null,
  ])("rechaza %s", (v) => {
    expect(safeInternalPath(v)).toBe("/");
  });
});
