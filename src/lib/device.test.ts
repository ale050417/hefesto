import { afterEach, describe, expect, it, vi } from "vitest";
import { appleOsVersion, isAppleMobile, isStandaloneApp } from "./device";

const IPHONE_17 =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IPHONE_15 =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1";
const IPAD_AS_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36";

function browser(
  ua: string,
  opts: { touch?: number; standalone?: boolean } = {},
) {
  vi.stubGlobal("navigator", {
    userAgent: ua,
    maxTouchPoints: opts.touch ?? 0,
    standalone: opts.standalone,
  });
  vi.stubGlobal("window", {
    matchMedia: (q: string) => ({
      matches: q === "(display-mode: standalone)" && opts.standalone === true,
    }),
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("device", () => {
  it("reconoce iPhone, iPad (que se presenta como Mac táctil) y descarta Android", () => {
    browser(IPHONE_17, { touch: 5 });
    expect(isAppleMobile()).toBe(true);
    browser(IPAD_AS_MAC, { touch: 5 });
    expect(isAppleMobile()).toBe(true);
    browser(IPAD_AS_MAC, { touch: 0 });
    expect(isAppleMobile()).toBe(false);
    browser(ANDROID, { touch: 5 });
    expect(isAppleMobile()).toBe(false);
  });

  it("lee la versión de iOS (y la de Safari en el iPad que dice ser Mac)", () => {
    browser(IPHONE_17);
    expect(appleOsVersion()).toEqual([17, 4]);
    browser(IPHONE_15);
    expect(appleOsVersion()).toEqual([15, 7]);
    browser(IPAD_AS_MAC, { touch: 5 });
    expect(appleOsVersion()).toEqual([18, 1]);
  });

  it("sabe si se abrió desde el ícono de inicio", () => {
    browser(IPHONE_17, { touch: 5, standalone: true });
    expect(isStandaloneApp()).toBe(true);
    browser(IPHONE_17, { touch: 5 });
    expect(isStandaloneApp()).toBe(false);
  });
});
