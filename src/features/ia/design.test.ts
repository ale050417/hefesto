import { describe, expect, it } from "vitest";
import {
  applyChoices,
  designFileName,
  designSystem,
  parseParts,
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

const figure = [
  "// @parte cuerpo | Cuerpo | #F2C230",
  "//  @parte ojos|Ojos|#111111",
  "// @parte cuerpo | Repetida | #000000",
  "// @parte mal | Sin color",
  'mostrar = "todo";',
  'module parte(id) { if (mostrar == "todo" || mostrar == id) children(); }',
  'parte("cuerpo") sphere(10);',
  'parte("ojos") cube(1);',
].join("\n");

describe("parseParts", () => {
  it("lee las partes con su nombre y su color", () => {
    expect(parseParts(figure)).toEqual([
      { id: "cuerpo", label: "Cuerpo", hex: "#f2c230" },
      { id: "ojos", label: "Ojos", hex: "#111111" },
    ]);
  });
  it("sin el interruptor «mostrar» la pieza es un solo cuerpo", () => {
    expect(parseParts("// @parte a | A | #ffffff\ncube(5);")).toEqual([]);
    expect(parseParts("cube(5);")).toEqual([]);
  });
});

describe("applyChoices", () => {
  const parts = parseParts(figure);
  it("pinta con el color elegido a mano", () => {
    const out = applyChoices(parts, {
      ojos: { base: "#111111", chosen: "#FF0000" },
    });
    expect(out.map((p) => p.hex)).toEqual(["#f2c230", "#ff0000"]);
  });
  it("si Opus cambió el color de la parte, manda el nuevo", () => {
    const out = applyChoices(parts, {
      ojos: { base: "#222222", chosen: "#ff0000" },
      cuerpo: { base: "#f2c230", chosen: "no-es-color" },
    });
    expect(out.map((p) => p.hex)).toEqual(["#f2c230", "#111111"]);
  });
});

describe("designSystem", () => {
  it("suma los filamentos del taller que tienen tono", () => {
    const text = designSystem([
      { name: "Rojo fuego", hex: "#e11d2a" },
      { name: "Sin tono", hex: "" },
    ]);
    expect(text).toContain("- Rojo fuego: #E11D2A");
    expect(text).not.toContain("Sin tono");
  });
  it("sin filamentos no agrega la lista", () => {
    expect(designSystem()).not.toContain("Filamentos que tiene el taller");
    expect(designSystem()).toContain("// @parte id | Nombre | #RRGGBB");
  });
});
