import webpush from "web-push";
import { describe, expect, it } from "vitest";
import { vapidKeysMatch } from "./push";

describe("vapidKeysMatch · las claves de los avisos tienen que ser pareja", () => {
  const a = webpush.generateVAPIDKeys();
  const b = webpush.generateVAPIDKeys();

  it("acepta un par generado junto", () => {
    expect(vapidKeysMatch(a.publicKey, a.privateKey)).toBe(true);
    expect(vapidKeysMatch(b.publicKey, b.privateKey)).toBe(true);
  });

  it("rechaza una privada de OTRO par, aunque las dos tengan formato válido", () => {
    // Es el caso que web-push no detecta: setVapidDetails las acepta igual.
    expect(() =>
      webpush.setVapidDetails(
        "https://hefesto3d.com.ar",
        a.publicKey,
        b.privateKey,
      ),
    ).not.toThrow();
    expect(vapidKeysMatch(a.publicKey, b.privateKey)).toBe(false);
    expect(vapidKeysMatch(b.publicKey, a.privateKey)).toBe(false);
  });

  it("rechaza claves vacías, cortadas o con basura sin romperse", () => {
    expect(vapidKeysMatch("", "")).toBe(false);
    expect(vapidKeysMatch(a.publicKey, "")).toBe(false);
    expect(vapidKeysMatch(a.publicKey, a.privateKey.slice(0, 20))).toBe(false);
    expect(vapidKeysMatch(a.publicKey.slice(0, 40), a.privateKey)).toBe(false);
    expect(vapidKeysMatch("[SENSITIVE]", "[SENSITIVE]")).toBe(false);
  });
});
