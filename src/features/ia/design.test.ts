import { describe, expect, it } from "vitest";
import {
  designFileName,
  extractScad,
  isWritingScad,
  stripScad,
} from "./design";

const answer = [
  "Te armé el llavero de 40 mm.",
  "",
  "```openscad",
  "d = 40; // diámetro",
  "cylinder(h = 3, d = d);",
  "```",
  "",
  "¿Le agrego el nombre?",
].join("\n");

describe("extractScad", () => {
  it("saca el modelo del bloque de código", () => {
    expect(extractScad(answer)).toBe(
      "d = 40; // diámetro\ncylinder(h = 3, d = d);",
    );
  });
  it("se queda con el último si hay más de uno", () => {
    expect(extractScad(`${answer}\n\`\`\`scad\ncube(5);\n\`\`\``)).toBe(
      "cube(5);",
    );
  });
  it("devuelve null si la respuesta no trae modelo", () => {
    expect(extractScad("¿De qué medida lo querés?")).toBeNull();
    expect(extractScad("```js\nconsole.log(1)\n```")).toBeNull();
  });
});

describe("stripScad", () => {
  it("deja el texto sin el código", () => {
    expect(stripScad(answer)).toBe(
      "Te armé el llavero de 40 mm.\n\n¿Le agrego el nombre?",
    );
  });
  it("oculta también el bloque que todavía se está escribiendo", () => {
    expect(stripScad("Va la pieza.\n\n```openscad\nd = 40;\ncyl")).toBe(
      "Va la pieza.",
    );
  });
});

describe("isWritingScad", () => {
  it("avisa mientras el bloque está abierto", () => {
    expect(isWritingScad("Va.\n```openscad\ncube(")).toBe(true);
    expect(isWritingScad(answer)).toBe(false);
    expect(isWritingScad("Va.")).toBe(false);
  });
});

describe("designFileName", () => {
  it("arma un nombre de archivo limpio", () => {
    expect(designFileName("Llavero de Sofí, 4 cm!")).toBe(
      "llavero-de-sofi-4-cm",
    );
    expect(designFileName("¿¿??")).toBe("pieza");
  });
});
