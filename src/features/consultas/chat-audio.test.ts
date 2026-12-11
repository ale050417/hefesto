import { describe, expect, it } from "vitest";
import { CHAT_AUDIO_MIME, MAX_CHAT_AUDIO_BYTES, chatAudioExt } from "./schemas";
import {
  formatSeconds,
  recorderErrorMessage,
} from "./components/use-audio-recorder";

// Audios en el chat de la consulta (sugerencia de Agustín, 2026-12-10).

describe("chatAudioExt · con qué extensión se guarda cada grabación", () => {
  it("acepta lo que graban los navegadores y la app", () => {
    expect(chatAudioExt("audio/webm;codecs=opus")).toBe("webm"); // Chrome
    expect(chatAudioExt("audio/webm")).toBe("webm");
    expect(chatAudioExt("video/webm")).toBe("webm"); // Chrome, a veces
    expect(chatAudioExt("audio/mp4")).toBe("m4a"); // Safari y la app
    expect(chatAudioExt("audio/mp4; codecs=mp4a.40.2")).toBe("m4a");
    expect(chatAudioExt("audio/ogg; codecs=opus")).toBe("ogg"); // Firefox
    expect(chatAudioExt("AUDIO/MPEG")).toBe("mp3");
  });

  it("rechaza lo que no es un audio", () => {
    expect(chatAudioExt("image/png")).toBeNull();
    expect(chatAudioExt("video/mp4")).toBeNull();
    expect(chatAudioExt("text/html")).toBeNull();
    expect(chatAudioExt("")).toBeNull();
  });

  it("cada extensión tiene el tipo con el que se sirve", () => {
    for (const type of [
      "audio/webm",
      "audio/ogg",
      "audio/mp4",
      "audio/aac",
      "audio/mpeg",
      "audio/wav",
    ]) {
      const ext = chatAudioExt(type)!;
      expect(CHAT_AUDIO_MIME[ext]).toBe(type);
    }
  });

  it("el tope entra en lo que deja subir el hosting (4,5 MB)", () => {
    expect(MAX_CHAT_AUDIO_BYTES).toBeLessThanOrEqual(4 * 1024 * 1024);
  });
});

describe("grabador · textos", () => {
  it("formatSeconds arma minutos y segundos", () => {
    expect(formatSeconds(0)).toBe("0:00");
    expect(formatSeconds(65.9)).toBe("1:05");
    expect(formatSeconds(300)).toBe("5:00");
    expect(formatSeconds(-4)).toBe("0:00");
  });

  it("explica por qué no se pudo grabar", () => {
    expect(
      recorderErrorMessage(new DOMException("x", "NotAllowedError")),
    ).toMatch(/permiso/);
    expect(
      recorderErrorMessage(new DOMException("x", "NotFoundError")),
    ).toMatch(/micrófono/);
    expect(
      recorderErrorMessage(new DOMException("x", "NotReadableError")),
    ).toMatch(/Otra aplicación/);
    expect(recorderErrorMessage(new Error("raro"))).toMatch(/No se pudo/);
  });
});
