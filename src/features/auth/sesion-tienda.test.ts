import { describe, expect, it } from "vitest";
import { hayCookieDeSesion } from "./sesion-tienda";

describe("hayCookieDeSesion", () => {
  it("reconoce la cookie entera y la partida en trozos", () => {
    expect(hayCookieDeSesion("sb-abc-auth-token=base64-xyz")).toBe(true);
    expect(
      hayCookieDeSesion("tema=1; sb-abc-auth-token.0=a; sb-abc-auth-token.1=b"),
    ).toBe(true);
  });

  it("sin sesión no hay que preguntarle nada al servidor", () => {
    expect(hayCookieDeSesion("")).toBe(false);
    expect(hayCookieDeSesion("tema=dark; _ga=GA1")).toBe(false);
    // Cookie vaciada al cerrar sesión.
    expect(hayCookieDeSesion("sb-abc-auth-token=")).toBe(false);
    // La del login con Google a medio hacer no es una sesión.
    expect(hayCookieDeSesion("sb-abc-auth-token-code-verifier=x")).toBe(false);
  });
});
