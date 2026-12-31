// @ts-check
// How a project starts its test browser: through `bench-browser`, which draws on the graphics card, waits for a free
// place and keeps every test browser of the computer under one CPU ceiling, or directly where it is not installed, as
// on CI (martonpaulo/workbench#3616). Node built-ins only.
//
//   Playwright  use: { launchOptions: testBrowser(chromium.executablePath()) }, or chromium.launch(testBrowser(...))
//   Puppeteer   puppeteer.launch({ ...testBrowser(chromePath()), headless: true })
//   A spawn     spawn(browser.executablePath, [...browser.args, "--headless", ...])
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const LAUNCHER = join(homedir(), ".local", "bin", "bench-browser");
/** A start limit that covers the wait for a free place. */
const START_MS = 180_000;

/**
 * Launch options for `program`, the browser the project pins. `software` asks for software drawing, for a test that
 * compares exact pixels or a picture shared with CI. `args` are the browser's own.
 */
export function testBrowser(
  /** @type {string} */ program,
  { args = /** @type {string[]} */ ([]), software = false } = {},
) {
  if (!existsSync(LAUNCHER)) return { executablePath: program, args };
  return {
    executablePath: LAUNCHER,
    args: [
      `--bench-program=${program}`,
      ...(software ? ["--bench-draw=software"] : []),
      ...args,
    ],
    timeout: START_MS,
  };
}
