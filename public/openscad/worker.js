// Diseño 3D (pedido de Ale, 2026-12-23): convierte un modelo OpenSCAD en STL
// dentro del navegador, en un hilo aparte para no trabar la pantalla.
// `openscad.js` es OpenSCAD compilado a WebAssembly (paquete
// openscad-wasm-prebuilt 1.2.0, licencia GPL-2.0-or-later: ver COPYING.txt).
//
// Piezas de varios colores (2026-12-24): si llegan `parts`, el modelo se arma
// una vez por parte con `-D mostrar="<id>"` y vuelve un STL por cada una.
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

/** Un STL binario vacío son 84 bytes (encabezado y cero triángulos). */
const EMPTY_STL = 84;

/** Arma el modelo una vez. `part` null = la pieza entera. */
async function compileOnce(scad, part) {
  const log = [];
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
      ...(part ? ["-D", `mostrar="${part}"`] : []),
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
  const empty = !stl || stl.byteLength <= EMPTY_STL;
  // Una parte que quedó sin nada, con el modelo sano, no es un error: se avisa
  // y se sigue con las demás.
  const onlyEmpty =
    log.some((l) => /top level object is empty/i.test(l)) &&
    !log.some((l) => /ERROR/.test(l));
  return {
    stl: empty
      ? null
      : stl.buffer.slice(stl.byteOffset, stl.byteOffset + stl.byteLength),
    failed: empty && (!part || !onlyEmpty),
    log,
  };
}

const problemsOf = (log) => {
  const problems = log.filter((l) => /ERROR|WARNING|error/.test(l));
  return (
    (problems.length > 0 ? problems : log.slice(-6)).join("\n").trim() ||
    "El modelo quedó vacío."
  );
};

self.onmessage = async (event) => {
  const { id, scad, fontFiles, parts } = event.data;
  try {
    await loadFonts(fontFiles ?? []);
    const wanted = Array.isArray(parts) && parts.length > 0 ? parts : [null];
    const done = [];
    const warnings = [];
    for (const part of wanted) {
      const result = await compileOnce(scad, part);
      if (result.failed) {
        self.postMessage({ id, ok: false, error: problemsOf(result.log) });
        return;
      }
      for (const line of result.log) {
        if (/WARNING/.test(line) && !warnings.includes(line)) {
          warnings.push(line);
        }
      }
      if (result.stl) done.push({ id: part, stl: result.stl });
      else warnings.push(`La parte «${part}» quedó vacía.`);
    }
    if (done.length === 0) {
      self.postMessage({ id, ok: false, error: "El modelo quedó vacío." });
      return;
    }
    self.postMessage(
      { id, ok: true, parts: done, warnings: warnings.slice(0, 5) },
      done.map((p) => p.stl),
    );
  } catch (error) {
    self.postMessage({
      id,
      ok: false,
      error: String(error && error.message ? error.message : error),
    });
  }
};
