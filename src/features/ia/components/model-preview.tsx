"use client";

import { useEffect, useRef, useState } from "react";
import { DESIGN_FONTS } from "../design";

/**
 * Vista 3D de una pieza de «Diseño 3D» (pedido de Ale, 2026-12-23). Convierte
 * el modelo OpenSCAD en STL dentro del navegador (public/openscad/worker.js),
 * lo muestra para girarlo y deja bajarlo. No gasta saldo: todo pasa en la
 * computadora de quien lo mira.
 */

type Compiled = { stl: ArrayBuffer; warnings: string[] };
type State =
  | { step: "idle" }
  | { step: "compiling" }
  | { step: "ready"; result: Compiled }
  | { step: "error"; message: string };

/** Lo que puede tardar un modelo pesado antes de darlo por colgado. */
const COMPILE_TIMEOUT_MS = 90_000;

type WorkerReply =
  | { id: number; ok: true; stl: ArrayBuffer; warnings: string[] }
  | { id: number; ok: false; error: string };

function compileScad(scad: string, signal: AbortSignal): Promise<Compiled> {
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
      COMPILE_TIMEOUT_MS,
    );
    signal.addEventListener("abort", onAbort);
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const reply = event.data;
      finish(() =>
        reply.ok
          ? resolve({ stl: reply.stl, warnings: reply.warnings })
          : reject(new Error(reply.error)),
      );
    };
    worker.onerror = () =>
      finish(() => reject(new Error("No se pudo cargar el motor 3D.")));
    worker.postMessage({
      id: 1,
      scad,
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
}: {
  scad: string;
  /** Nombre de archivo sin extensión. */
  name: string;
  /** Armar la vista apenas aparece (la última versión); el resto, a pedido. */
  auto: boolean;
  /** Pedirle a Opus que arregle un modelo que no compiló. */
  onFix?: (error: string) => void;
}) {
  const [state, setState] = useState<State>(
    auto ? { step: "compiling" } : { step: "idle" },
  );
  const [size, setSize] = useState<[number, number, number] | null>(null);
  const [wanted, setWanted] = useState(auto);
  const canvasHost = useRef<HTMLDivElement>(null);

  // Compila cuando hace falta.
  useEffect(() => {
    if (!wanted) return;
    const abort = new AbortController();
    compileScad(scad, abort.signal).then(
      (result) => setState({ step: "ready", result }),
      (error: Error) => {
        if (!abort.signal.aborted) {
          setState({ step: "error", message: error.message });
        }
      },
    );
    return () => abort.abort();
  }, [scad, wanted]);

  // Dibuja la pieza cuando ya hay STL.
  const stl = state.step === "ready" ? state.result.stl : null;
  useEffect(() => {
    const host = canvasHost.current;
    if (!stl || !host) return;
    let disposed = false;
    let cleanup = () => {};

    void (async () => {
      const THREE = await import("three");
      const { STLLoader } =
        await import("three/examples/jsm/loaders/STLLoader.js");
      const { OrbitControls } =
        await import("three/examples/jsm/controls/OrbitControls.js");
      if (disposed) return;

      const geometry = new STLLoader().parse(stl);
      geometry.computeVertexNormals();
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      const dims = new THREE.Vector3();
      box.getSize(dims);
      const center = new THREE.Vector3();
      box.getCenter(center);
      setSize([dims.x, dims.y, dims.z]);

      const css = getComputedStyle(document.documentElement);
      const gold = css.getPropertyValue("--gold").trim() || "#d4a24c";

      const scene = new THREE.Scene();
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(gold),
          roughness: 0.55,
          metalness: 0.05,
          flatShading: true,
        }),
      );
      scene.add(mesh);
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
      const observer = new ResizeObserver(fit);
      observer.observe(host);
      fit();

      cleanup = () => {
        observer.disconnect();
        controls.dispose();
        geometry.dispose();
        mesh.material.dispose();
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
  }, [stl]);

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
  return (
    <div className="mt-2">
      <div
        ref={canvasHost}
        className="h-[300px] w-full overflow-hidden rounded-lg border sm:h-[380px]"
        style={{ ...frame, cursor: "grab" }}
        aria-label="Vista 3D de la pieza. Arrastrá para girarla."
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => download(result.stl, `${name}.stl`, "model/stl")}
        >
          Descargar STL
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
        base son 10 mm.
      </div>
      {result.warnings.length > 0 ? (
        <div className="text-dim mt-1 text-[11.5px]">
          Avisos del modelo: {result.warnings.join(" · ")}
        </div>
      ) : null}
    </div>
  );
}
