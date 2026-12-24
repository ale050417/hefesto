import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import {
  build3mf,
  buildStlZip,
  mergeStl,
  stlToIndexed,
  stlTriangleCount,
} from "./model-export";

/** STL binario con los triángulos dados (cada uno, 9 coordenadas). */
function stl(triangles: number[][]): ArrayBuffer {
  const out = new ArrayBuffer(84 + triangles.length * 50);
  const view = new DataView(out);
  view.setUint32(80, triangles.length, true);
  triangles.forEach((tri, t) => {
    tri.forEach((n, i) => view.setFloat32(84 + t * 50 + 12 + i * 4, n, true));
  });
  return out;
}

// Un tetraedro: 4 caras que comparten 4 vértices.
const A = [0, 0, 0];
const B = [10, 0, 0];
const C = [0, 10, 0];
const D = [0, 0, 10.5];
const tetra = stl([
  [...A, ...C, ...B],
  [...A, ...B, ...D],
  [...B, ...C, ...D],
  [...C, ...A, ...D],
]);

describe("stlToIndexed", () => {
  it("une los vértices repetidos", () => {
    const mesh = stlToIndexed(tetra);
    expect(mesh.vertices).toHaveLength(4 * 3);
    expect(mesh.triangles).toHaveLength(4 * 3);
    expect(Math.max(...mesh.triangles)).toBe(3);
  });
  it("descarta triángulos sin superficie y archivos cortados", () => {
    expect(stlToIndexed(stl([[...A, ...A, ...B]])).triangles).toEqual([]);
    expect(stlTriangleCount(tetra.slice(0, 84 + 120))).toBe(2);
    expect(stlTriangleCount(new ArrayBuffer(10))).toBe(0);
  });
});

const parts = [
  { id: "cuerpo", label: "Cuerpo & base", hex: "#f2c230", stl: tetra },
  { id: "ojos", label: "Ojos", hex: "#111111", stl: tetra },
];

describe("build3mf", () => {
  it("arma un 3MF con una parte por color", () => {
    const files = unzipSync(build3mf(parts, "Gato"));
    expect(Object.keys(files).sort()).toEqual([
      "3D/3dmodel.model",
      "[Content_Types].xml",
      "_rels/.rels",
    ]);
    const model = strFromU8(files["3D/3dmodel.model"]!);
    expect(model).toContain(
      '<base name="Cuerpo &amp; base" displaycolor="#F2C230FF"/>',
    );
    expect(model).toContain(
      '<object id="3" type="model" name="Ojos" pid="1" pindex="1">',
    );
    expect(model).toContain('<vertex x="0" y="0" z="10.5"/>');
    expect(model.match(/<triangle /g)).toHaveLength(8);
    expect(model).toContain('<component objectid="2"/>');
    expect(model).toContain('<item objectid="4"/>');
  });
});

describe("buildStlZip", () => {
  it("trae un STL por parte y la lista de colores", () => {
    const files = unzipSync(buildStlZip(parts, "gato"));
    expect(Object.keys(files).sort()).toEqual([
      "colores.txt",
      "gato-1-cuerpo.stl",
      "gato-2-ojos.stl",
    ]);
    expect(files["gato-2-ojos.stl"]!.byteLength).toBe(tetra.byteLength);
    expect(strFromU8(files["colores.txt"]!)).toContain("Ojos (#111111)");
  });
});

describe("mergeStl", () => {
  it("junta todos los triángulos en un STL", () => {
    const merged = mergeStl([tetra, tetra]);
    expect(stlTriangleCount(merged)).toBe(8);
    expect(merged.byteLength).toBe(84 + 8 * 50);
    expect(stlToIndexed(merged).vertices).toHaveLength(12);
  });
});
