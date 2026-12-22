import { afterEach, describe, expect, it, vi } from "vitest";
import { canShareVideo, shareVideoFile, videoFileInfo } from "./share-video";

let n = 0;
const video = (ext = "mp4") => `https://videos.test/chat-${++n}.${ext}`;

function fakeFetch() {
  const mock = vi.fn(async () => ({
    ok: true,
    status: 200,
    blob: async () => new Blob(["video"]),
  }));
  vi.stubGlobal("fetch", mock);
  return mock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("videoFileInfo", () => {
  it("saca el formato de la dirección", () => {
    expect(videoFileInfo("https://x.test/a/b.MOV?v=1", "hefesto")).toEqual({
      name: "hefesto.mov",
      type: "video/quicktime",
    });
    expect(videoFileInfo("https://x.test/a/b", "hefesto")).toEqual({
      name: "hefesto.mp4",
      type: "video/mp4",
    });
  });
});

describe("shareVideoFile", () => {
  it("manda el archivo de video, no un link", async () => {
    fakeFetch();
    const share = vi.fn<(data: ShareData) => Promise<void>>(
      async () => undefined,
    );
    vi.stubGlobal("navigator", { share, canShare: () => true });
    expect(await shareVideoFile(video(), "hefesto-3d")).toBe("shared");
    const data = share.mock.calls[0]![0];
    expect(data.url).toBeUndefined();
    expect(data.files![0]!.name).toBe("hefesto-3d.mp4");
    expect(data.files![0]!.type).toBe("video/mp4");
    expect(data.files![0]!.size).toBe(5);
  });

  it("si el toque venció, el segundo sale sin volver a bajarlo", async () => {
    const fetchMock = fakeFetch();
    const share = vi
      .fn(async () => undefined)
      .mockRejectedValueOnce(
        Object.assign(new Error("x"), { name: "NotAllowedError" }),
      );
    vi.stubGlobal("navigator", { share, canShare: () => true });
    const url = video();
    expect(await shareVideoFile(url, "x")).toBe("retry");
    expect(await shareVideoFile(url, "x")).toBe("shared");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("una descarga fallida no queda guardada", async () => {
    const fetchMock = fakeFetch();
    fetchMock.mockRejectedValueOnce(new Error("sin red"));
    const share = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share, canShare: () => true });
    const url = video();
    expect(await shareVideoFile(url, "x")).toBe("failed");
    expect(share).not.toHaveBeenCalled();
    expect(await shareVideoFile(url, "x")).toBe("shared");
  });

  it("si el navegador no comparte ese formato, no baja nada", async () => {
    const fetchMock = fakeFetch();
    vi.stubGlobal("navigator", {
      share: async () => undefined,
      canShare: (d: ShareData) => d.files![0]!.type === "video/mp4",
    });
    expect(canShareVideo(video("mp4"))).toBe(true);
    expect(await shareVideoFile(video("mov"), "x")).toBe("unsupported");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
