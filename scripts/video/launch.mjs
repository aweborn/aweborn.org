// Chrome for filming: a real phone-sized window at a real device scale factor, with a coarse
// (finger) pointer, and no DevTools device emulation.
//
// Why not page.setViewport({ deviceScaleFactor }): that is emulation, and Chrome changes the
// emulation and puts it back around every screenshot taken at the emulated scale. The page sees
// that each time: a finger held on a stick is dropped, and a frame takes several times as long
// (2026-12-28: the star could not be steered at an emulated scale of 2, and could at 1).
// A screenshot from a second DevTools session avoids that, but comes out at 1x.
import puppeteer from "puppeteer-core";
import { existsSync } from "node:fs";

const CHROME = process.env.CHROME ?? ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => existsSync(p));

/** A browser whose windows are `width` × `height` CSS px at `scale` device pixels each. */
export function launchPhone({ width = 390, height = 844, scale = 2 } = {}) {
  return puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    defaultViewport: null,
    args: [
      "--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--mute-audio",
      "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
      `--window-size=${width},${height}`, `--force-device-scale-factor=${scale}`, "--hide-scrollbars",
      "--touch-events=enabled",
      // pointer: coarse, hover: none, as on a phone (2 = coarse, 1 = no hover)
      "--blink-settings=primaryPointerType=2,availablePointerTypes=2,primaryHoverType=1,availableHoverTypes=1",
    ],
  });
}
