import { strToU8, zipSync } from "fflate";

/**
 * Archivos para bajar de «Diseño 3D» cuando la pieza tiene varias partes de
 * color (pedido de Ale, 2026-12-24). Módulo puro: recibe los STL que armó el
 * navegador y devuelve los bytes del archivo.
 *
 * - 3MF: un solo archivo con todas las partes, cada una con su nombre y su
 *   color. Los laminadores (Bambu Studio, Orca, PrusaSlicer) lo abren como un
 *   objeto con varias partes, listo para asignarle un filamento a cada una.
 * - ZIP: un STL por parte, para cualquier programa.
 * - STL único: todas las partes juntas, para imprimir en un solo color.
 */

export type ExportPart = {
  id: string;
  label: string;
  /** #rrggbb */
  hex: string;
  /** STL binario. */
  stl: ArrayBuffer;
};

const STL_HEADER = 80;
const STL_TRIANGLE = 50;

/** Cantidad de triángulos de un STL binario (0 si está cortado). */
export function stlTriangleCount(stl: ArrayBuffer): number {
  if (stl.byteLength < STL_HEADER + 4) return 0;
  const declared = new DataView(stl).getUint32(STL_HEADER, true);
  const fits = Math.floor((stl.byteLength - STL_HEADER - 4) / STL_TRIANGLE);
  return Math.min(declared, fits);
}

/**
 * Malla con vértices compartidos, que es lo que pide el 3MF. El STL repite
 * cada vértice en cada triángulo: acá se unen los que coinciden exactamente.
 */
export function stlToIndexed(stl: ArrayBuffer): {
  vertices: number[];
  triangles: number[];
} {
  const view = new DataView(stl);
  const count = stlTriangleCount(stl);
  const index = new Map<string, number>();
  const vertices: number[] = [];
  const triangles: number[] = [];
  for (let t = 0; t < count; t++) {
    // Cada triángulo: normal (12 bytes), tres vértices (36) y 2 de relleno.
    const at = STL_HEADER + 4 + t * STL_TRIANGLE + 12;
    const corner: number[] = [];
    for (let v = 0; v < 3; v++) {
      const x = view.getFloat32(at + v * 12, true);
      const y = view.getFloat32(at + v * 12 + 4, true);
      const z = view.getFloat32(at + v * 12 + 8, true);
      const key = `${x},${y},${z}`;
      let i = index.get(key);
      if (i === undefined) {
        i = vertices.length / 3;
        index.set(key, i);
        vertices.push(x, y, z);
      }
      corner.push(i);
    }
    const [a, b, c] = corner as [number, number, number];
    // Un triángulo con dos puntas iguales no tiene superficie.
    if (a !== b && b !== c && a !== c) triangles.push(a, b, c);
  }
  return { vertices, triangles };
}

const xml = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Hasta la milésima de milímetro, sin ceros de más. */
const num = (n: number) => String(Number(n.toFixed(4)));

/** El archivo 3D/3dmodel.model de un 3MF con una parte por color. */
export function build3mfModel(parts: ExportPart[], title: string): string {
  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<model unit="millimeter" xml:lang="es" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">',
    `<metadata name="Title">${xml(title)}</metadata>`,
    '<metadata name="Application">Hefesto 3D</metadata>',
    "<resources>",
    '<basematerials id="1">',
    ...parts.map(
      (p) =>
        `<base name="${xml(p.label)}" displaycolor="${p.hex.toUpperCase()}FF"/>`,
    ),
    "</basematerials>",
  ];
  parts.forEach((part, i) => {
    const mesh = stlToIndexed(part.stl);
    out.push(
      `<object id="${i + 2}" type="model" name="${xml(part.label)}" pid="1" pindex="${i}">`,
      "<mesh>",
      "<vertices>",
    );
    for (let v = 0; v < mesh.vertices.length; v += 3) {
      out.push(
        `<vertex x="${num(mesh.vertices[v]!)}" y="${num(mesh.vertices[v + 1]!)}" z="${num(mesh.vertices[v + 2]!)}"/>`,
      );
    }
    out.push("</vertices>", "<triangles>");
    for (let t = 0; t < mesh.triangles.length; t += 3) {
      out.push(
        `<triangle v1="${mesh.triangles[t]}" v2="${mesh.triangles[t + 1]}" v3="${mesh.triangles[t + 2]}"/>`,
      );
    }
    out.push("</triangles>", "</mesh>", "</object>");
  });
  // Un objeto que junta todas las partes: el laminador las mantiene alineadas.
  const groupId = parts.length + 2;
  out.push(
    `<object id="${groupId}" type="model" name="${xml(title)}">`,
    "<components>",
    ...parts.map((_, i) => `<component objectid="${i + 2}"/>`),
    "</components>",
    "</object>",
    "</resources>",
    "<build>",
    `<item objectid="${groupId}"/>`,
    "</build>",
    "</model>",
  );
  return out.join("\n");
}

const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>';
const RELS =
  '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';

/** Un 3MF con todas las partes, cada una con su color. */
export function build3mf(parts: ExportPart[], title: string): Uint8Array {
  return zipSync(
    {
      "[Content_Types].xml": strToU8(CONTENT_TYPES),
      "_rels/.rels": strToU8(RELS),
      "3D/3dmodel.model": strToU8(build3mfModel(parts, title)),
    },
    { level: 6 },
  );
}

/** Nombre de archivo seguro para una parte. */
const partFile = (name: string, part: ExportPart, n: number) =>
  `${name}-${n}-${part.id}.stl`;

/** Un ZIP con un STL por parte (numerados en el orden de la pieza). */
export function buildStlZip(parts: ExportPart[], name: string): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  parts.forEach((part, i) => {
    files[partFile(name, part, i + 1)] = new Uint8Array(part.stl);
  });
  files["colores.txt"] = strToU8(
    parts
      .map(
        (p, i) =>
          `${partFile(name, p, i + 1)}  ->  ${p.label} (${p.hex.toUpperCase()})`,
      )
      .join("\r\n"),
  );
  return zipSync(files, { level: 6 });
}

/** Todas las partes en un solo STL binario, para imprimir en un color. */
export function mergeStl(stls: ArrayBuffer[]): ArrayBuffer {
  const counts = stls.map(stlTriangleCount);
  const total = counts.reduce((a, b) => a + b, 0);
  const out = new Uint8Array(STL_HEADER + 4 + total * STL_TRIANGLE);
  out.set(strToU8("Hefesto 3D"), 0);
  new DataView(out.buffer).setUint32(STL_HEADER, total, true);
  let at = STL_HEADER + 4;
  stls.forEach((stl, i) => {
    const bytes = counts[i]! * STL_TRIANGLE;
    out.set(new Uint8Array(stl, STL_HEADER + 4, bytes), at);
    at += bytes;
  });
  return out.buffer;
}
