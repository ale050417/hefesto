import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  canCopyImages,
  canShareFiles,
  copyImageToClipboard,
  isAppleMobile,
  isTouchDevice,
  photoFileName,
  prepareImage,
  shareImageFile,
} from "./share-image";

/** Un navegador de mentira: lo justo para bajar, convertir y compartir. */
function fakeBrowser(opts: { width?: number; height?: number } = {}) {
  const calls = {
    fetch: [] as string[],
    fill: [] as string[],
    toBlob: [] as Array<{ type: string; width: number; height: number }>,
    closed: 0,
  };
  const fetchMock = vi.fn(async (url: string) => {
    calls.fetch.push(url);
    return { ok: true, status: 200, blob: async () => new Blob(["webp"]) };
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({
      width: opts.width ?? 1000,
      height: opts.height ?? 1000,
      close: () => {
        calls.closed++;
      },
    })),
  );
  vi.stubGlobal("document", {
    createElement: () => {
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({
          set fillStyle(v: string) {
            calls.fill.push(v);
          },
          fillRect: () => undefined,
          drawImage: () => undefined,
        }),
        toBlob: (done: (b: Blob) => void, type: string) => {
          calls.toBlob.push({
            type,
            width: canvas.width,
            height: canvas.height,
          });
          done(new Blob(["img"], { type }));
        },
      };
      return canvas;
    },
  });
  return { calls, fetchMock };
}

let n = 0;
/** Cada prueba usa su propia foto: lo convertido queda guardado en memoria. */
const photo = () => `https://fotos.test/producto-${++n}.webp`;

beforeEach(() => {
  vi.stubGlobal("navigator", { userAgent: "test", maxTouchPoints: 0 });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("prepareImage", () => {
  it("achica al lado máximo sin deformar y pone fondo blanco al JPG", async () => {
    const { calls } = fakeBrowser({ width: 3200, height: 1600 });
    const blob = await prepareImage(photo(), "jpeg");
    expect(blob.type).toBe("image/jpeg");
    expect(calls.toBlob).toEqual([
      { type: "image/jpeg", width: 1600, height: 800 },
    ]);
    expect(calls.fill).toEqual(["#ffffff"]);
    expect(calls.closed).toBe(1);
  });

  it("no agranda una foto chica, y el PNG va sin fondo", async () => {
    const { calls } = fakeBrowser({ width: 800, height: 600 });
    const blob = await prepareImage(photo(), "png");
    expect(blob.type).toBe("image/png");
    expect(calls.toBlob).toEqual([
      { type: "image/png", width: 800, height: 600 },
    ]);
    expect(calls.fill).toEqual([]);
  });

  it("la misma foto se baja una sola vez; una falla no queda guardada", async () => {
    const { fetchMock } = fakeBrowser();
    const url = photo();
    await Promise.all([prepareImage(url, "jpeg"), prepareImage(url, "jpeg")]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const broken = photo();
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 404,
      blob: async () => new Blob([]),
    });
    await expect(prepareImage(broken, "jpeg")).rejects.toThrow("404");
    // El segundo intento vuelve a pedirla (y ahora sale bien).
    await expect(prepareImage(broken, "jpeg")).resolves.toBeInstanceOf(Blob);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe("photoFileName", () => {
  it("deja un nombre de archivo prolijo", () => {
    expect(photoFileName("Llavero Ñandú — APL", "jpg")).toBe(
      "llavero-nandu-apl.jpg",
    );
    expect(photoFileName("huevo-dragon", "jpg")).toBe("huevo-dragon.jpg");
    expect(photoFileName("¡¡!!", "png")).toBe("foto.png");
  });
});

describe("qué puede este dispositivo", () => {
  it("distingue teléfono de compu", () => {
    vi.stubGlobal("window", {
      matchMedia: (q: string) => ({ matches: q === "(pointer: coarse)" }),
    });
    expect(isTouchDevice()).toBe(true);
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    expect(isTouchDevice()).toBe(false);
  });

  it("reconoce iPhone y iPad (que se presenta como Mac táctil)", () => {
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
      maxTouchPoints: 5,
    });
    expect(isAppleMobile()).toBe(true);
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      maxTouchPoints: 5,
    });
    expect(isAppleMobile()).toBe(true);
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      maxTouchPoints: 0,
    });
    expect(isAppleMobile()).toBe(false);
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9)",
      maxTouchPoints: 5,
    });
    expect(isAppleMobile()).toBe(false);
  });

  it("sin las funciones del navegador no promete nada", () => {
    expect(canShareFiles()).toBe(false);
    expect(canCopyImages()).toBe(false);
    // Un navegador que comparte links pero no archivos (Firefox en Android).
    vi.stubGlobal("navigator", {
      share: async () => undefined,
      canShare: () => false,
    });
    expect(canShareFiles()).toBe(false);
  });
});

describe("shareImageFile", () => {
  it("sin hoja de compartir avisa que no puede, sin bajar nada", async () => {
    const { fetchMock } = fakeBrowser();
    expect(await shareImageFile({ url: photo(), name: "x" })).toBe(
      "unsupported",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("manda la foto en JPG con el texto de comentario", async () => {
    fakeBrowser();
    const share = vi.fn<(data: ShareData) => Promise<void>>(
      async () => undefined,
    );
    vi.stubGlobal("navigator", { share, canShare: () => true });
    const outcome = await shareImageFile({
      url: photo(),
      name: "Huevo de dragón",
      text: "Huevo de dragón — $8.500\nhttps://hefesto3d.com.ar/producto/huevo",
    });
    expect(outcome).toBe("shared");
    const data = share.mock.calls[0]![0];
    expect(data.text).toBe(
      "Huevo de dragón — $8.500\nhttps://hefesto3d.com.ar/producto/huevo",
    );
    expect(data.files).toHaveLength(1);
    expect(data.files![0]!.name).toBe("huevo-de-dragon.jpg");
    expect(data.files![0]!.type).toBe("image/jpeg");
  });

  it("si el navegador no acepta foto + texto, va la foto sola", async () => {
    fakeBrowser();
    const share = vi.fn<(data: ShareData) => Promise<void>>(
      async () => undefined,
    );
    vi.stubGlobal("navigator", {
      share,
      canShare: (d: ShareData) => d.text === undefined,
    });
    expect(
      await shareImageFile({ url: photo(), name: "x", text: "hola" }),
    ).toBe("shared");
    const data = share.mock.calls[0]![0];
    expect(data.text).toBeUndefined();
    expect(data.files).toHaveLength(1);
  });

  it("distingue cancelar, el toque vencido y la falla", async () => {
    fakeBrowser();
    const fail = (name: string) =>
      vi.fn(async () => {
        throw Object.assign(new Error(name), { name });
      });
    vi.stubGlobal("navigator", {
      share: fail("AbortError"),
      canShare: () => true,
    });
    expect(await shareImageFile({ url: photo(), name: "x" })).toBe("cancelled");
    vi.stubGlobal("navigator", {
      share: fail("NotAllowedError"),
      canShare: () => true,
    });
    expect(await shareImageFile({ url: photo(), name: "x" })).toBe("retry");
    vi.stubGlobal("navigator", {
      share: fail("DataError"),
      canShare: () => true,
    });
    expect(await shareImageFile({ url: photo(), name: "x" })).toBe("failed");
  });

  it("si la foto no se puede bajar, no abre la hoja", async () => {
    const { fetchMock } = fakeBrowser();
    fetchMock.mockRejectedValueOnce(new Error("sin red"));
    const share = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share, canShare: () => true });
    expect(await shareImageFile({ url: photo(), name: "x" })).toBe("failed");
    expect(share).not.toHaveBeenCalled();
  });
});

describe("copyImageToClipboard", () => {
  class FakeClipboardItem {
    constructor(public data: Record<string, unknown>) {}
  }

  it("copia la foto como PNG", async () => {
    fakeBrowser();
    vi.stubGlobal("ClipboardItem", FakeClipboardItem);
    const write = vi.fn<(items: FakeClipboardItem[]) => Promise<void>>(
      async () => undefined,
    );
    vi.stubGlobal("navigator", { clipboard: { write } });
    expect(canCopyImages()).toBe(true);
    expect(await copyImageToClipboard(photo())).toBe(true);
    const item = write.mock.calls[0]![0][0]!;
    expect(Object.keys(item.data)).toEqual(["image/png"]);
    const blob = await (item.data["image/png"] as Promise<Blob>);
    expect(blob.type).toBe("image/png");
  });

  it("si el navegador no acepta la foto 'en camino', espera y copia", async () => {
    fakeBrowser();
    vi.stubGlobal("ClipboardItem", FakeClipboardItem);
    const write = vi
      .fn<(items: FakeClipboardItem[]) => Promise<void>>(async () => undefined)
      .mockRejectedValueOnce(new TypeError("promesa no admitida"));
    vi.stubGlobal("navigator", { clipboard: { write } });
    expect(await copyImageToClipboard(photo())).toBe(true);
    expect(write).toHaveBeenCalledTimes(2);
    // El segundo intento lleva la foto ya resuelta.
    expect(write.mock.calls[1]![0][0]!.data["image/png"]).toBeInstanceOf(Blob);
  });

  it("devuelve false si no se puede (sin portapapeles o sin foto)", async () => {
    const { fetchMock } = fakeBrowser();
    expect(await copyImageToClipboard(photo())).toBe(false);
    vi.stubGlobal("ClipboardItem", FakeClipboardItem);
    const write = vi.fn(async (items: FakeClipboardItem[]) => {
      await items[0]!.data["image/png"];
    });
    vi.stubGlobal("navigator", { clipboard: { write } });
    fetchMock.mockRejectedValueOnce(new Error("sin red"));
    expect(await copyImageToClipboard(photo())).toBe(false);
  });
});
