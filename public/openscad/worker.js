// Diseño 3D (pedido de Ale, 2026-12-23): convierte un modelo OpenSCAD en STL
// dentro del navegador, en un hilo aparte para no trabar la pantalla.
// `openscad.js` es OpenSCAD compilado a WebAssembly (paquete
// openscad-wasm-prebuilt 1.2.0, licencia GPL-2.0-or-later: ver COPYING.txt).
import { createOpenSCAD } from "./openscad.js";

/** Tipografías ya bajadas: nombre de archivo → bytes. */
const fonts = new Map();

async function loadFonts(files) {
  await Promise.all(
    files.map(async (file) => {
      if (fonts.has(file)) return;
      const res = await fetch(`/fonts/${file}`);
      if (res.ok) fonts.set(file, new Uint8Array(await res.arrayBuffer()));
    }),
  );
}

self.onmessage = async (event) => {
  const { id, scad, fontFiles } = event.data;
  const log = [];
  try {
    await loadFonts(fontFiles ?? []);
    // Cada compilación usa una instancia nueva: OpenSCAD corre una sola vez.
    const openscad = await createOpenSCAD({
      print: (t) => log.push(t),
      printErr: (t) => log.push(t),
    });
    const inst = openscad.getInstance();
    inst.FS.mkdir("/fonts");
    inst.FS.writeFile(
      "/fonts/fonts.conf",
      '<?xml version="1.0"?><fontconfig><dir>/fonts</dir></fontconfig>',
    );
    for (const [file, bytes] of fonts) {
      inst.FS.writeFile(`/fonts/${file}`, bytes);
    }
    inst.FS.writeFile("/in.scad", scad);
    let code;
    try {
      code = inst.callMain([
        "/in.scad",
        "--backend=manifold",
        "--export-format=binstl",
        "-o",
        "/out.stl",
      ]);
    } catch {
      code = 1;
    }
    let stl = null;
    if (code === 0) {
      try {
        stl = inst.FS.readFile("/out.stl", { encoding: "binary" });
      } catch {
        stl = null;
      }
    }
    // Un STL binario vacío son 84 bytes (encabezado y cero triángulos).
    if (!stl || stl.byteLength <= 84) {
      const problems = log.filter((l) => /ERROR|WARNING|error/.test(l));
      self.postMessage({
        id,
        ok: false,
        error:
          (problems.length > 0 ? problems : log.slice(-6)).join("\n").trim() ||
          "El modelo quedó vacío.",
      });
      return;
    }
    const warnings = log.filter((l) => /WARNING/.test(l)).slice(0, 5);
    const buffer = stl.buffer.slice(
      stl.byteOffset,
      stl.byteOffset + stl.byteLength,
    );
    self.postMessage({ id, ok: true, stl: buffer, warnings }, [buffer]);
  } catch (error) {
    self.postMessage({
      id,
      ok: false,
      error: String(error && error.message ? error.message : error),
    });
  }
};
