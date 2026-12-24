"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  applyChoices,
  DESIGN_FONTS,
  parseParts,
  type ColorChoices,
  type DesignColor,
  type DesignPart,
} from "../design";
import { build3mf, buildStlZip, mergeStl } from "../model-export";

/**
 * Vista 3D de una pieza de «Diseño 3D» (pedido de Ale, 2026-12-23). Convierte
 * el modelo OpenSCAD en STL dentro del navegador (public/openscad/worker.js),
 * lo muestra para girarlo y deja bajarlo. No gasta saldo: todo pasa en la
 * computadora de quien lo mira.
 *
 * Con partes de color (2026-12-24): cada parte se arma por separado, se pinta
 * con su color y se le puede cambiar tocándola. Se baja como 3MF (todas las
 * partes con su color), como un STL por color o como un STL único.
 */

/** `id` null = pieza de un solo cuerpo, sin partes declaradas. */
type CompiledPart = { id: string | null; stl: ArrayBuffer };
type Compiled = { parts: CompiledPart[]; warnings: string[] };
type State =
  | { step: "idle" }
  | { step: "compiling" }
  | { step: "ready"; result: Compiled }
  | { step: "error"; message: string };

/** Lo que puede tardar un modelo pesado antes de darlo por colgado. */
const COMPILE_TIMEOUT_MS = 90_000;
/** Lo que se le suma de espera por cada parte de más. */
const PART_TIMEOUT_MS = 30_000;
/** Color de una pieza que no declara partes. */
const PLAIN: DesignPart = { id: "pieza", label: "Pieza", hex: "#d4a24c" };
const STORE_PREFIX = "hefesto:3d:colores:";

function readChoices(storageKey: string | null): ColorChoices {
  if (!storageKey || typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORE_PREFIX + storageKey);
    const data: unknown = raw ? JSON.parse(raw) : null;
    return data && typeof data === "object" ? (data as ColorChoices) : {};
  } catch {
    return {};
  }
}

type WorkerReply =
  | { id: number; ok: true; parts: CompiledPart[]; warnings: string[] }
  | { id: number; ok: false; error: string };

function compileScad(
  scad: string,
  parts: string[],
  signal: AbortSignal,
): Promise<Compiled> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker("/openscad/worker.js", { type: "module" });
    } catch {
      reject(new Error("Este navegador no puede armar la vista 3D."));
      return;
    }
    const finish = (fn: () => void) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      worker.terminate();
      fn();
    };
    const onAbort = () => finish(() => reject(new Error("cancelado")));
    const timer = setTimeout(
      () =>
        finish(() =>
          reject(
            new Error(
              "El modelo tardó demasiado en armarse. Pedí una versión más simple.",
            ),
          ),
        ),
      COMPILE_TIMEOUT_MS + Math.max(0, parts.length - 1) * PART_TIMEOUT_MS,
    );
    signal.addEventListener("abort", onAbort);
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const reply = event.data;
      finish(() =>
        reply.ok
          ? resolve({ parts: reply.parts, warnings: reply.warnings })
          : reject(new Error(reply.error)),
      );
    };
    worker.onerror = () =>
      finish(() => reject(new Error("No se pudo cargar el motor 3D.")));
    worker.postMessage({
      id: 1,
      scad,
      parts,
      fontFiles: DESIGN_FONTS.map((f) => f.file),
    });
  });
}

function download(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const mm = (n: number) =>
  n.toLocaleString("es-AR", { maximumFractionDigits: 1 });

export function ModelPreview({
  scad,
  name,
  auto,
  onFix,
  palette = [],
  storageKey = null,
}: {
  scad: string;
  /** Nombre de archivo sin extensión. */
  name: string;
  /** Armar la vista apenas aparece (la última versión); el resto, a pedido. */
  auto: boolean;
  /** Pedirle a Opus que arregle un modelo que no compiló. */
  onFix?: (error: string) => void;
  /** Colores de filamento del taller, para elegir. */
  palette?: DesignColor[];
  /** Dónde recordar los colores elegidos a mano (la conversación). */
  storageKey?: string | null;
}) {
  const [state, setState] = useState<State>(
    auto ? { step: "compiling" } : { step: "idle" },
  );
  const [size, setSize] = useState<[number, number, number] | null>(null);
  const [wanted, setWanted] = useState(auto);
  const canvasHost = useRef<HTMLDivElement>(null);
  const declared = useMemo(() => parseParts(scad), [scad]);
  const [choices, setChoices] = useState<ColorChoices>(() =>
    readChoices(storageKey),
  );
  const [editing, setEditing] = useState<string | null>(null);
  /** La escena ya armada: para repintar sin volver a construirla. */
  const painter = useRef<((colors: Map<string, string>) => void) | null>(null);
  const colorsRef = useRef(new Map<string, string>());

  const compiled = state.step === "ready" ? state.result : null;
  /** Las partes que de verdad se armaron, con el color que se muestra. */
  const parts = useMemo(() => {
    if (!compiled) return [];
    const base = compiled.parts.map(
      (p) => declared.find((d) => d.id === p.id) ?? PLAIN,
    );
    return applyChoices(base, choices);
  }, [compiled, declared, choices]);

  useEffect(() => {
    const colors = new Map(parts.map((p) => [p.id, p.hex]));
    colorsRef.current = colors;
    painter.current?.(colors);
  }, [parts]);

  function choose(part: DesignPart, hex: string | null) {
    const original = declared.find((d) => d.id === part.id)?.hex ?? PLAIN.hex;
    const next = { ...choices };
    if (hex === null || hex.toLowerCase() === original) delete next[part.id];
    else next[part.id] = { base: original, chosen: hex.toLowerCase() };
    setChoices(next);
    if (storageKey) {
      try {
        window.localStorage.setItem(
          STORE_PREFIX + storageKey,
          JSON.stringify(next),
        );
      } catch {
        // Sin lugar para guardar: el color queda solo mientras dure la página.
      }
    }
  }

  // Compila cuando hace falta.
  useEffect(() => {
    if (!wanted) return;
    const abort = new AbortController();
    compileScad(
      scad,
      declared.map((p) => p.id),
      abort.signal,
    ).then(
      (result) => setState({ step: "ready", result }),
      (error: Error) => {
        if (!abort.signal.aborted) {
          setState({ step: "error", message: error.message });
        }
      },
    );
    return () => abort.abort();
  }, [scad, declared, wanted]);

  // Dibuja la pieza cuando ya está armada.
  useEffect(() => {
    const host = canvasHost.current;
    if (!compiled || !host) return;
    let disposed = false;
    let cleanup = () => {};

    void (async () => {
      const THREE = await import("three");
      const { STLLoader } =
        await import("three/examples/jsm/loaders/STLLoader.js");
      const { OrbitControls } =
        await import("three/examples/jsm/controls/OrbitControls.js");
      const { toCreasedNormals } =
        await import("three/examples/jsm/utils/BufferGeometryUtils.js");
      if (disposed) return;

      const loader = new STLLoader();
      const box = new THREE.Box3();
      const meshes = compiled.parts.map((part) => {
        // Curvas suaves y aristas marcadas: lo redondo no se ve facetado.
        const geometry = toCreasedNormals(loader.parse(part.stl), Math.PI / 5);
        geometry.computeBoundingBox();
        box.union(geometry.boundingBox!);
        const mesh = new THREE.Mesh(
          geometry,
          new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.04 }),
        );
        mesh.name = part.id ?? PLAIN.id;
        return mesh;
      });
      const dims = new THREE.Vector3();
      box.getSize(dims);
      const center = new THREE.Vector3();
      box.getCenter(center);
      setSize([dims.x, dims.y, dims.z]);

      const scene = new THREE.Scene();
      for (const mesh of meshes) scene.add(mesh);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x555566, 1.6));
      const sun = new THREE.DirectionalLight(0xffffff, 1.8);
      scene.add(sun);

      // La base de impresión: una grilla en Z = 0 con cuadros de 10 mm.
      const reach = Math.max(dims.x, dims.y, dims.z, 1);
      const cells = Math.max(4, Math.ceil((reach * 1.6) / 10));
      const grid = new THREE.GridHelper(cells * 10, cells, 0x888888, 0x888888);
      grid.rotation.x = Math.PI / 2;
      grid.position.set(center.x, center.y, box.min.z);
      const gridMaterial = grid.material as InstanceType<typeof THREE.Material>;
      gridMaterial.transparent = true;
      gridMaterial.opacity = 0.35;
      scene.add(grid);

      const camera = new THREE.PerspectiveCamera(38, 1, 0.1, reach * 40);
      // OpenSCAD usa Z hacia arriba.
      camera.up.set(0, 0, 1);
      // Lo bastante lejos para que entre entera, mirándola desde arriba y de costado.
      const radius = Math.max(dims.length() / 2, 1);
      const distance = (radius / Math.sin((38 * Math.PI) / 360)) * 1.05;
      const from = new THREE.Vector3(0.5, -0.75, 0.75).normalize();
      camera.position.copy(center).addScaledVector(from, distance);
      sun.position.copy(camera.position);

      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      host.appendChild(renderer.domElement);
      renderer.domElement.style.display = "block";
      renderer.domElement.style.touchAction = "none";

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.copy(center);
      controls.update();

      // Se dibuja solo cuando algo cambia: no gasta batería con la pieza quieta.
      const draw = () => {
        sun.position.copy(camera.position);
        renderer.render(scene, camera);
      };
      const fit = () => {
        const w = host.clientWidth;
        const h = host.clientHeight;
        if (w === 0 || h === 0) return;
        renderer.setSize(w, h, false);
        renderer.domElement.style.width = `${w}px`;
        renderer.domElement.style.height = `${h}px`;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        draw();
      };
      controls.addEventListener("change", draw);
      const paint = (colors: Map<string, string>) => {
        for (const mesh of meshes) {
          mesh.material.color.set(colors.get(mesh.name) ?? PLAIN.hex);
        }
        draw();
      };
      paint(colorsRef.current);
      painter.current = paint;
      const observer = new ResizeObserver(fit);
      observer.observe(host);
      fit();

      cleanup = () => {
        painter.current = null;
        observer.disconnect();
        controls.dispose();
        for (const mesh of meshes) {
          mesh.geometry.dispose();
          mesh.material.dispose();
        }
        grid.geometry.dispose();
        gridMaterial.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    })().catch(() => {
      if (!disposed) {
        setState({
          step: "error",
          message: "Este navegador no pudo mostrar la vista 3D.",
        });
      }
    });

    return () => {
      disposed = true;
      cleanup();
    };
  }, [compiled]);

  const frame = {
    borderColor: "var(--border)",
    background: "var(--hover)",
  } as const;

  if (state.step === "idle") {
    return (
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => {
            setState({ step: "compiling" });
            setWanted(true);
          }}
        >
          Ver esta versión en 3D
        </button>
      </div>
    );
  }

  if (state.step === "compiling") {
    return (
      <div
        className="text-dim mt-2 flex h-40 items-center justify-center rounded-lg border text-[13px]"
        style={frame}
        role="status"
      >
        Armando la pieza en 3D…
      </div>
    );
  }

  if (state.step === "error") {
    return (
      <div
        className="mt-2 rounded-lg px-3 py-2 text-[13px]"
        style={{
          background: "rgba(217, 106, 90, 0.12)",
          color: "var(--danger)",
        }}
        role="alert"
      >
        <div className="font-medium">El modelo no se pudo armar.</div>
        <pre className="mt-1 max-h-28 overflow-auto text-[11.5px] whitespace-pre-wrap opacity-90">
          {state.message}
        </pre>
        <div className="mt-2 flex flex-wrap gap-2">
          {onFix ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onFix(state.message)}
            >
              Pedirle que lo arregle
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => download(scad, `${name}.scad`, "text/plain")}
          >
            Bajar el código
          </button>
        </div>
      </div>
    );
  }

  const { result } = state;
  const multi = result.parts.length > 1;
  const exportParts = () =>
    parts.map((p, i) => ({ ...p, stl: result.parts[i]!.stl }));
  const whole = () =>
    multi ? mergeStl(result.parts.map((p) => p.stl)) : result.parts[0]!.stl;
  const active = parts.find((p) => p.id === editing) ?? null;
  const activeOriginal = active
    ? (declared.find((d) => d.id === active.id)?.hex ?? PLAIN.hex)
    : null;
  const filamentOf = (hex: string) =>
    palette.find((c) => c.hex.toLowerCase() === hex)?.name ?? null;

  return (
    <div className="mt-2">
      <div
        ref={canvasHost}
        className="h-[300px] w-full overflow-hidden rounded-lg border sm:h-[380px]"
        style={{ ...frame, cursor: "grab" }}
        aria-label="Vista 3D de la pieza. Arrastrá para girarla."
      />

      {/* Colores: una ficha por parte; al tocarla se elige el filamento. */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="text-dim text-xs">
          {multi ? "Colores:" : "Color:"}
        </span>
        {parts.map((p) => (
          <button
            key={p.id}
            type="button"
            className="flex items-center gap-1.5 rounded-full border py-1 pr-2.5 pl-1 text-xs"
            style={{
              borderColor: editing === p.id ? "var(--gold)" : "var(--border)",
              background: editing === p.id ? "var(--hover)" : "transparent",
              color: "var(--text)",
            }}
            aria-expanded={editing === p.id}
            title={`Cambiar el color de ${p.label}`}
            onClick={() => setEditing(editing === p.id ? null : p.id)}
          >
            <span
              className="h-5 w-5 rounded-full border"
              style={{ background: p.hex, borderColor: "var(--border)" }}
              aria-hidden
            />
            {p.label}
            {filamentOf(p.hex) ? (
              <span className="text-dim">· {filamentOf(p.hex)}</span>
            ) : null}
          </button>
        ))}
      </div>
      {active ? (
        <div className="mt-2 rounded-lg border p-2.5" style={frame}>
          <div className="text-dim mb-2 text-xs">
            Color de <b style={{ color: "var(--text)" }}>{active.label}</b>
            {palette.length > 0 ? ": elegí un filamento del taller" : ""}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {palette.map((c) => {
              const hex = c.hex.toLowerCase();
              return (
                <button
                  key={`${c.name}-${hex}`}
                  type="button"
                  className="h-7 w-7 rounded-full border-2"
                  style={{
                    background: hex,
                    borderColor:
                      active.hex === hex ? "var(--gold)" : "var(--border)",
                  }}
                  title={c.name}
                  aria-label={c.name}
                  aria-pressed={active.hex === hex}
                  onClick={() => choose(active, hex)}
                />
              );
            })}
            <label className="text-dim flex items-center gap-1.5 text-xs">
              {palette.length > 0 ? "Otro:" : "Elegí el color:"}
              <input
                type="color"
                value={active.hex}
                onChange={(e) => choose(active, e.target.value)}
                className="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0"
                aria-label={`Otro color para ${active.label}`}
              />
            </label>
            {activeOriginal !== active.hex ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => choose(active, null)}
              >
                Volver al original
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {multi ? (
          <>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              title="Un solo archivo con todas las partes y sus colores, para abrir en el laminador"
              onClick={() =>
                download(
                  build3mf(exportParts(), name) as BlobPart,
                  `${name}.3mf`,
                  "model/3mf",
                )
              }
            >
              Descargar con colores (3MF)
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              title="Un STL por cada color, en un ZIP"
              onClick={() =>
                download(
                  buildStlZip(exportParts(), name) as BlobPart,
                  `${name}-por-color.zip`,
                  "application/zip",
                )
              }
            >
              Un STL por color
            </button>
          </>
        ) : null}
        <button
          type="button"
          className={`btn btn-sm ${multi ? "btn-secondary" : "btn-primary"}`}
          title={
            multi ? "Todo junto, para imprimir en un solo color" : undefined
          }
          onClick={() => download(whole(), `${name}.stl`, "model/stl")}
        >
          {multi ? "STL en un color" : "Descargar STL"}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => download(scad, `${name}.scad`, "text/plain")}
          title="El modelo en OpenSCAD, por si querés abrirlo y tocarlo a mano"
        >
          Bajar el código
        </button>
        {size ? (
          <span className="text-dim text-xs">
            {mm(size[0])} × {mm(size[1])} × {mm(size[2])} mm
          </span>
        ) : null}
      </div>
      <div className="text-faint mt-1 text-[11.5px]">
        Arrastrá para girar, rueda o pellizco para acercar. Cada cuadro de la
        base son 10 mm. Tocá una parte de la lista para cambiarle el color.
      </div>
      {result.warnings.length > 0 ? (
        <div className="text-dim mt-1 text-[11.5px]">
          Avisos del modelo: {result.warnings.join(" · ")}
        </div>
      ) : null}
    </div>
  );
}
