import { test as base, expect } from "@playwright/test";

// Every test reads the country list and the flags from the local fixtures
// below, so a loaded machine or a slow network cannot keep the search
// disabled or a palette from rendering. A test that installs its own catalog
// or flag route overrides these, as Playwright runs the latest matching route
// first. Only a test that sets `liveSources` reads the pinned CDNs.
const test = base.extend({
  liveSources: [false, { option: true }],
  page: async ({ page, liveSources }, use) => {
    if (!liveSources) {
      await page.route(COUNTRY_DATA_PATTERN, (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(createCatalogPayload()),
        }),
      );
      await page.route(FLAG_PATTERN, (route) =>
        route.fulfill({
          status: 200,
          contentType: "image/svg+xml",
          body: createFixtureFlagSvg(route.request().url()),
        }),
      );
    }

    await use(page);
  },
});

// Three horizontal stripes in each tested country's flag colors, so each
// country keeps a palette of its own; any other code gets a neutral tricolor.
// Paraguay's stripes are reordered, as a white middle stripe without its
// emblem yields two near-identical light options.
const FIXTURE_FLAG_STRIPES = {
  br: ["#009739", "#FEDD00", "#012169"],
  py: ["#FFFFFF", "#0038A8", "#D52B1E"],
  bo: ["#D52B1E", "#F9E300", "#007934"],
  es: ["#AA151B", "#F1BF00", "#AA151B"],
};

function createFixtureFlagSvg(url) {
  const code = url.split("/").pop().replace(".svg", "");
  const stripes = FIXTURE_FLAG_STRIPES[code] ?? [
    "#0D9488",
    "#F97316",
    "#7C3AED",
  ];
  const rects = stripes
    .map(
      (fill, index) =>
        `<rect y="${index}" width="3" height="1" fill="${fill}"/>`,
    )
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 3">${rects}</svg>`;
}

const testedCountries = [
  { name: "Paraguay", code: "PY" },
  { name: "Brazil", code: "BR" },
  { name: "Bolivia", code: "BO" },
  { name: "Spain", code: "ES" },
];

const forbiddenBackgrounds = new Set(["#FFFFFF", "#94A3B8", "#334155"]);

async function installDiagnostics(page) {
  const diagnostics = {
    consoleErrors: [],
    failedRequests: [],
  };

  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) {
      diagnostics.consoleErrors.push(message.text());
    }
  });

  page.on("pageerror", (error) => {
    diagnostics.consoleErrors.push(error.message);
  });

  page.on("requestfailed", (request) => {
    diagnostics.failedRequests.push(
      `${request.failure()?.errorText ?? "failed"} ${request.url()}`,
    );
  });

  page.on("response", (response) => {
    if (response.status() >= 400) {
      diagnostics.failedRequests.push(`${response.status()} ${response.url()}`);
    }
  });

  return diagnostics;
}

async function openApp(page) {
  await page.goto("./", {
    waitUntil: "networkidle",
  });
  await expect(page.locator("#country-search")).toBeEnabled();
}

async function searchCountry(page, query) {
  const input = page.locator("#country-search");

  await input.fill(query);
  await expect(page.locator("#country-options")).toBeVisible();
}

async function selectCountry(page, query, code) {
  await searchCountry(page, query);

  const option = page
    .locator("#country-options [role='option']")
    .filter({
      hasText: code,
    })
    .first();

  await expect(option).toBeVisible();
  await option.click();
  await expect(page.locator(".palette-option")).toHaveCount(3);
  await expect(page.locator("#output-name")).toHaveText(`${code}.svg`);
}

async function downloadCurrentFile(page) {
  return Promise.all([
    page.waitForEvent("download"),
    page.locator("#download-button").click(),
  ]).then(([downloadEvent]) => downloadEvent);
}

function paletteInputs(page) {
  return page.locator('#palette-options input[name="badge-background"]');
}

async function getPaletteHexes(page) {
  return page
    .locator(".palette-hex")
    .evaluateAll((elements) =>
      elements.map((element) => element.textContent.trim()),
    );
}

async function assertDropdownIsAboveContent(page) {
  const result = await page.evaluate(() => {
    const list = document.querySelector("#country-options");
    const rect = list.getBoundingClientRect();
    const style = getComputedStyle(list);
    const pointX = rect.left + Math.min(24, rect.width / 2);
    const pointY = rect.top + Math.min(24, rect.height / 2);
    const topElement = document.elementFromPoint(pointX, pointY);

    return {
      visible: rect.width > 0 && rect.height > 0,
      zIndex: Number(style.zIndex),
      topElementIsDropdown:
        topElement === list || Boolean(topElement?.closest("#country-options")),
      withinViewport:
        rect.left >= 0 &&
        rect.right <= window.innerWidth &&
        rect.top >= 0 &&
        rect.bottom <= window.innerHeight,
    };
  });

  expect(result.visible).toBe(true);
  expect(result.zIndex).toBeGreaterThanOrEqual(80);
  expect(result.topElementIsDropdown).toBe(true);
  expect(result.withinViewport).toBe(true);
}

test("combobox opens, filters, rejects free text, and supports keyboard and pointer selection", async ({
  page,
}) => {
  const diagnostics = await installDiagnostics(page);
  await openApp(page);

  const input = page.locator("#country-search");

  await input.focus();
  await expect(page.locator("#country-options")).toBeVisible();
  await assertDropdownIsAboveContent(page);

  await input.fill("zzzzzz");
  await expect(page.locator(".country-no-results")).toHaveText(
    "No countries found.",
  );
  await expect(page.locator("#country-status")).toHaveText(
    "No countries found for \u201Czzzzzz\u201D.",
  );
  await expect(page.locator("#country-status")).toHaveAttribute(
    "data-state",
    "warning",
  );
  await expect(page.locator("#country-options [role='option']")).toHaveCount(0);
  await expect(page.locator(".country-no-results")).not.toHaveAttribute(
    "role",
    /.*/,
  );

  await input.fill("Paraguay");
  await expect(
    page.locator("#country-options [role='option']").first(),
  ).toContainText("PY");
  await expect(page.locator("#country-status")).toHaveText("Countries loaded.");

  await input.fill("zzzzzz");
  await expect(page.locator("#country-status")).toHaveText(
    "No countries found for \u201Czzzzzz\u201D.",
  );
  await input.fill("");
  await expect(page.locator("#country-status")).toHaveText("Countries loaded.");

  await input.fill("Paraguay");

  await input.press("ArrowDown");
  await expect(input).toHaveAttribute(
    "aria-activedescendant",
    /country-option-/,
  );

  await input.press("ArrowUp");
  await expect(input).toHaveAttribute(
    "aria-activedescendant",
    /country-option-/,
  );

  await input.press("Escape");
  await expect(page.locator("#country-options")).toBeHidden();

  await input.fill("Brazil");
  await page.mouse.click(10, 10);
  await expect(page.locator("#country-options")).toBeHidden();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#output-name")).toHaveText("--");

  await input.fill("PY");
  await input.press("ArrowDown");
  await input.press("Enter");
  await expect(page.locator("#output-name")).toHaveText("PY.svg");
  await expect(page.locator(".palette-option")).toHaveCount(3);

  await page.locator("#clear-search").click();
  await expect(input).toHaveValue("");
  await expect(page.locator("#output-name")).toHaveText("--");
  await expect(page.locator("#download-button")).toBeDisabled();

  expect(diagnostics.consoleErrors).toEqual([]);
  expect(diagnostics.failedRequests).toEqual([]);
});

test("generates deterministic palettes, previews every option, and downloads self-contained SVGs", async ({
  page,
}) => {
  const diagnostics = await installDiagnostics(page);
  await openApp(page);

  for (const country of testedCountries) {
    await selectCountry(page, country.name, country.code);

    const hexes = await getPaletteHexes(page);
    expect(hexes).toHaveLength(3);
    expect(new Set(hexes).size).toBe(3);

    for (const hex of hexes) {
      expect(hex).toMatch(/^#[0-9A-F]{6}$/);
      expect(forbiddenBackgrounds.has(hex)).toBe(false);
    }

    const distances = await page.evaluate(async (colors) => {
      const { colorDistance } = await import("./js/palette.js");
      const parse = (hex) => ({
        r: Number.parseInt(hex.slice(1, 3), 16),
        g: Number.parseInt(hex.slice(3, 5), 16),
        b: Number.parseInt(hex.slice(5, 7), 16),
      });

      return colors.flatMap((first, firstIndex) =>
        colors
          .slice(firstIndex + 1)
          .map((second) => colorDistance(parse(first), parse(second))),
      );
    }, hexes);

    expect(Math.min(...distances)).toBeGreaterThan(0.07);

    const previewColors = [];

    for (let index = 0; index < 3; index += 1) {
      await page.locator(".palette-option").nth(index).click();
      await expect(paletteInputs(page).nth(index)).toBeChecked();
      await expect(page.locator("#selected-color")).toHaveText(hexes[index]);

      const previewColor = await page
        .locator("#preview-canvas > svg rect")
        .getAttribute("fill");
      previewColors.push(previewColor);
    }

    expect(previewColors).toEqual(hexes);

    const download = await downloadCurrentFile(page);

    expect(download.suggestedFilename()).toBe(`${country.code}.svg`);

    const path = await download.path();
    const svgText = await import("node:fs/promises").then((fs) =>
      fs.readFile(path, "utf8"),
    );

    expect(svgText).toContain('viewBox="0 0 1024 1024"');
    expect(svgText).toContain(`fill="${hexes[2]}"`);
    expect(svgText).toContain('width="558"');
    expect(svgText).toContain('height="351"');
    expect(svgText).toContain("data:image/svg+xml;base64,");
    expect(svgText).not.toMatch(/href="https?:\/\//);
  }

  await page.locator("#clear-search").click();
  await selectCountry(page, "Brazil", "BR");

  await page.getByLabel("PNG").check();
  await expect(page.locator("#output-name")).toHaveText("BR.png");
  await expect(page.locator("#download-label")).toHaveText("Download PNG");

  const pngDownload = await downloadCurrentFile(page);
  expect(pngDownload.suggestedFilename()).toBe("BR.png");

  const pngPath = await pngDownload.path();
  const pngBytes = await import("node:fs/promises").then((fs) =>
    fs.readFile(pngPath),
  );

  expect(pngBytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");

  await page.getByLabel("JPG").check();
  await expect(page.locator("#output-name")).toHaveText("BR.jpg");
  await expect(page.locator("#download-label")).toHaveText("Download JPG");

  const jpgDownload = await downloadCurrentFile(page);
  expect(jpgDownload.suggestedFilename()).toBe("BR.jpg");

  const jpgPath = await jpgDownload.path();
  const jpgBytes = await import("node:fs/promises").then((fs) =>
    fs.readFile(jpgPath),
  );

  expect(jpgBytes.subarray(0, 2).toString("hex")).toBe("ffd8");
  await page.getByLabel("SVG").check();

  await page.locator("#clear-search").click();
  await selectCountry(page, "Brazil", "BR");
  const firstBrazil = await getPaletteHexes(page);
  await page.locator("#clear-search").click();
  await selectCountry(page, "BR", "BR");
  expect(await getPaletteHexes(page)).toEqual(firstBrazil);

  await page.locator("#clear-search").click();
  await selectCountry(page, "Paraguay", "PY");
  const firstParaguay = await getPaletteHexes(page);
  await page.locator("#clear-search").click();
  await selectCountry(page, "PY", "PY");
  expect(await getPaletteHexes(page)).toEqual(firstParaguay);

  expect(diagnostics.consoleErrors).toEqual([]);
  expect(diagnostics.failedRequests).toEqual([]);
});

test("curated palettes preserve clear flag color families", async ({
  page,
}) => {
  await openApp(page);

  const hexes = await page.evaluate(async () => {
    const { createDeterministicPalette } = await import("./js/palette.js");
    const flagSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 3">
      <rect width="3" height="1" fill="#D52B1E"/>
      <rect y="1" width="3" height="1" fill="#F9E300"/>
      <rect y="2" width="3" height="1" fill="#007934"/>
    </svg>`;

    return createDeterministicPalette(flagSvg).then((palette) =>
      palette.map((option) => option.hex),
    );
  });

  expect(hexes).toHaveLength(3);
  expect(hexes).toContain("#EF4444");
  expect(hexes).toContain("#FACC15");
  expect(hexes).toContain("#22C55E");
});

test("layout remains usable at desktop and mobile viewports", async ({
  page,
  viewport,
}) => {
  await openApp(page);
  await searchCountry(page, "Paraguay");
  await assertDropdownIsAboveContent(page);
  await page.locator("#country-options [role='option']").first().click();
  await expect(page.locator(".palette-option")).toHaveCount(3);

  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    downloadVisible: (() => {
      const rect = document
        .querySelector("#download-button")
        .getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= window.innerHeight;
    })(),
    previewVisible: (() => {
      const rect = document
        .querySelector("#preview-canvas")
        .getBoundingClientRect();
      return (
        rect.width >= 280 &&
        rect.height >= 280 &&
        rect.top < window.innerHeight &&
        rect.bottom > 0
      );
    })(),
  }));

  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.viewportWidth);

  if (viewport.width >= 940) {
    expect(metrics.scrollHeight).toBeLessThanOrEqual(
      metrics.viewportHeight + 1,
    );
    expect(metrics.downloadVisible).toBe(true);
    expect(metrics.previewVisible).toBe(true);
  } else {
    await page.locator("#preview-canvas").scrollIntoViewIfNeeded();
    await expect(page.locator("#preview-canvas")).toBeInViewport();
    await page.locator("#download-button").scrollIntoViewIfNeeded();
    await expect(page.locator("#download-button")).toBeInViewport();

    const touchTargets = await page
      .locator(".button:visible, #country-search, .palette-option")
      .evaluateAll((elements) =>
        elements.map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            width: rect.width,
            height: rect.height,
          };
        }),
      );

    expect(touchTargets.every((rect) => rect.height >= 44)).toBe(true);
  }

  // Compact density is expressed by scoped token overrides, so the panels must
  // resolve to the compact padding and radius below 641px and to the base
  // values above it.
  const panel = await page.locator(".controls-panel").evaluate((element) => {
    const style = getComputedStyle(element);

    return {
      padding: style.paddingTop,
      radius: style.borderTopLeftRadius,
    };
  });

  if (viewport.width <= 640) {
    expect(panel).toEqual({ padding: "16px", radius: "15px" });
  } else if (viewport.height > 900) {
    expect(panel).toEqual({ padding: "22px", radius: "18px" });
  } else {
    expect(panel).toEqual({ padding: "16px", radius: "18px" });
  }
});

test("a test reads the local country and flag fixtures unless it opts into the live sources", async ({
  page,
}) => {
  await openApp(page);
  // Neither source knows the code AA, so a listed option and a rendered
  // palette prove both answers came from the fixtures.
  await selectCountry(page, "Country AA", "AA");
});

test.describe("the live country source", () => {
  test.use({ liveSources: true });

  // The one test that reads the pinned CDNs, so a change of either source
  // still shows. It allows the network longer than the local fixtures need.
  test("the pinned country list and flag load and render a palette", async ({
    page,
  }) => {
    const diagnostics = await installDiagnostics(page);

    await page.goto("./", { waitUntil: "load" });
    await expect(page.locator("#country-search")).toBeEnabled({
      timeout: 30_000,
    });
    await expect(page.locator("#country-status")).toHaveText(
      "Countries loaded.",
    );
    await searchCountry(page, "Paraguay");
    await expect(
      page.locator("#country-options [role='option']").first(),
    ).toContainText("PY");
    await page.locator("#country-options [role='option']").first().click();
    await expect(page.locator(".palette-option")).toHaveCount(3, {
      timeout: 30_000,
    });

    expect(diagnostics.consoleErrors).toEqual([]);
    expect(diagnostics.failedRequests).toEqual([]);
  });
});

test("the source note credits both data sources", async ({
  page,
  viewport,
}) => {
  await openApp(page);

  const sourceNote = page.locator(".source-note");

  await expect(sourceNote).toContainText("world-countries");
  await expect(sourceNote).toContainText("FlagCDN");

  if (viewport.width > 640) {
    await expect(sourceNote).toBeVisible();
  }
});

const COUNTRY_DATA_PATTERN = "**/world-countries@*/dist/countries.json";

function createCatalogPayload() {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const payload = [
    {
      cca2: "BR",
      name: {
        common: "Brazil",
        official: "Federative Republic of Brazil",
      },
    },
    {
      cca2: "PY",
      name: {
        common: "Paraguay",
        official: "Republic of Paraguay",
      },
    },
    {
      cca2: "BO",
      name: {
        common: "Bolivia",
        official: "Plurinational State of Bolivia",
      },
    },
    {
      cca2: "ES",
      name: {
        common: "Spain",
        official: "Kingdom of Spain",
      },
    },
  ];

  const usedCodes = new Set(payload.map((country) => country.cca2));

  for (const first of letters) {
    for (const second of letters) {
      const code = `${first}${second}`;

      if (usedCodes.has(code)) {
        continue;
      }

      usedCodes.add(code);
      payload.push({
        cca2: code,
        name: {
          common: `Country ${code}`,
          official: `Country ${code}`,
        },
      });

      if (payload.length >= 120) {
        return payload;
      }
    }
  }

  return payload;
}

function createGate() {
  let release;
  const promise = new Promise((resolve) => {
    release = resolve;
  });

  return { promise, release };
}

// Serves the catalog request from a local plan so failure and recovery are
// deterministic and no live CDN is involved.
async function installCatalogRoute(page, plan) {
  const tracker = { attempts: 0 };

  await page.route(COUNTRY_DATA_PATTERN, async (route) => {
    const step = plan[Math.min(tracker.attempts, plan.length - 1)];

    tracker.attempts += 1;

    if (step.gate) {
      await step.gate;
    }

    if (step.ok) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(createCatalogPayload()),
      });

      return;
    }

    await route.abort("failed");
  });

  return tracker;
}

async function expectCatalogFailureState(page) {
  await expect(page.locator("#country-status")).toHaveText(
    "The country list could not be loaded. Check the connection and try again.",
  );
  await expect(page.locator("#country-status")).toHaveAttribute(
    "data-state",
    "error",
  );
  await expect(page.locator("#country-search")).toBeDisabled();
  await expect(page.locator("#country-retry")).toBeVisible();
  await expect(page.locator("#country-retry")).toBeEnabled();
  await expect(page.locator("#status-message")).toHaveText(
    "Country search is unavailable until the country list loads.",
  );

  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );

  expect(overflows).toBe(false);
}

test("a failed catalog load recovers through the in-page retry control", async ({
  page,
}) => {
  const gate = createGate();
  const tracker = await installCatalogRoute(page, [
    { ok: false },
    { ok: true, gate: gate.promise },
  ]);

  await page.goto("./", { waitUntil: "load" });

  await expectCatalogFailureState(page);
  expect(tracker.attempts).toBe(1);

  const retry = page.locator("#country-retry");

  await retry.focus();
  await retry.press("Enter");

  await expect(page.locator("#country-status")).toHaveText(
    "Retrying the country list...",
  );
  await expect(retry).toBeDisabled();

  // A second activation while one attempt is in flight must not start another request.
  await page.locator("#country-retry").dispatchEvent("click");
  expect(tracker.attempts).toBe(2);

  gate.release();

  const input = page.locator("#country-search");

  await expect(input).toBeEnabled();
  await expect(page.locator("#country-status")).toHaveText("Countries loaded.");
  await expect(page.locator("#country-status")).toHaveAttribute(
    "data-state",
    "success",
  );
  await expect(page.locator("#status-message")).toHaveText(
    "Choose a country to begin.",
  );
  await expect(retry).toBeHidden();
  await expect(input).toBeFocused();
  expect(tracker.attempts).toBe(2);

  await input.fill("Paraguay");
  await expect(
    page.locator("#country-options [role='option']").first(),
  ).toContainText("PY");
});

test("a repeated catalog failure stays retryable and never reports success", async ({
  page,
}) => {
  const tracker = await installCatalogRoute(page, [{ ok: false }]);

  await page.goto("./", { waitUntil: "load" });

  await expectCatalogFailureState(page);
  expect(tracker.attempts).toBe(1);

  const retry = page.locator("#country-retry");

  await retry.focus();
  await retry.press("Enter");

  await expect(page.locator("#country-status")).toHaveAttribute(
    "data-state",
    "error",
  );
  await expectCatalogFailureState(page);
  await expect(retry).toBeFocused();
  expect(tracker.attempts).toBe(2);

  await retry.press("Enter");

  await expectCatalogFailureState(page);
  await expect(retry).toBeFocused();
  expect(tracker.attempts).toBe(3);
});

test("a settling retry leaves focus the user moved elsewhere alone", async ({
  page,
}) => {
  const failureGate = createGate();
  const successGate = createGate();
  const tracker = await installCatalogRoute(page, [
    { ok: false },
    { ok: false, gate: failureGate.promise },
    { ok: true, gate: successGate.promise },
  ]);

  await page.goto("./", { waitUntil: "load" });
  await expectCatalogFailureState(page);

  const retry = page.locator("#country-retry");
  const pngFormat = page.locator("#format-options input[value='png']");
  const jpgFormat = page.locator("#format-options input[value='jpg']");

  // A failing retry must not pull focus off a control the user chose while waiting.
  await retry.focus();
  await retry.press("Enter");
  await expect(page.locator("#country-status")).toHaveText(
    "Retrying the country list...",
  );

  await pngFormat.focus();
  await expect(pngFormat).toBeFocused();

  failureGate.release();

  await expectCatalogFailureState(page);
  await expect(pngFormat).toBeFocused();
  expect(tracker.attempts).toBe(2);

  // A succeeding retry must not pull focus away either, and must not open the
  // suggestion list over the control the user is actually operating.
  await retry.focus();
  await retry.press("Enter");
  await expect(page.locator("#country-status")).toHaveText(
    "Retrying the country list...",
  );

  await jpgFormat.focus();
  await expect(jpgFormat).toBeFocused();

  successGate.release();

  const input = page.locator("#country-search");

  await expect(input).toBeEnabled();
  await expect(page.locator("#country-status")).toHaveText("Countries loaded.");
  await expect(jpgFormat).toBeFocused();
  await expect(page.locator("#country-options")).toBeHidden();
  expect(tracker.attempts).toBe(3);
});

const FLAG_PATTERN = "https://flagcdn.com/*.svg";

// Serves every flag from a local plain SVG so touch coverage never depends on
// the live CDN.
async function installFlagRoute(page) {
  await page.route(FLAG_PATTERN, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2">
        <rect width="3" height="2" fill="#D52B1E"/>
        <rect width="1" height="2" fill="#007934"/>
      </svg>`,
    });
  });
}

// Real touch input, so the browser resolves the gesture itself instead of the
// test deciding whether a press was a drag or a tap.
async function dispatchTouchDrag(session, { x, y, distance, steps = 8 }) {
  const point = (offsetY) => [
    {
      x,
      y: offsetY,
      radiusX: 6,
      radiusY: 6,
      force: 1,
    },
  ];

  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: point(y),
  });

  for (let step = 1; step <= steps; step += 1) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: point(y - (distance * step) / steps),
    });
  }

  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

async function dispatchTouchTap(session, { x, y }) {
  const touchPoints = [{ x, y, radiusX: 6, radiusY: 6, force: 1 }];

  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints,
  });

  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

test("a touch drag scrolls the suggestion list instead of selecting a country", async ({
  page,
  hasTouch,
  viewport,
}) => {
  test.skip(
    !hasTouch || viewport.width !== 390,
    "Touch coverage runs at 390 x 844.",
  );

  await installCatalogRoute(page, [{ ok: true }]);
  await installFlagRoute(page);
  await openApp(page);

  const input = page.locator("#country-search");
  const list = page.locator("#country-options");

  await input.fill("Country");
  await expect(list).toBeVisible();

  const overflow = await list.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    scrollTop: element.scrollTop,
  }));

  expect(overflow.scrollHeight).toBeGreaterThan(overflow.clientHeight);
  expect(overflow.scrollTop).toBe(0);

  const box = await list.boundingBox();
  const session = await page.context().newCDPSession(page);

  await dispatchTouchDrag(session, {
    x: box.x + box.width / 2,
    y: box.y + box.height - 24,
    distance: box.height - 48,
  });

  await expect
    .poll(() => list.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);

  await expect(list).toBeVisible();
  await expect(page.locator("#output-name")).toHaveText("--");
  await expect(input).toHaveValue("Country");

  // The list scrolled, so the tap target is whichever option the scroll
  // actually brought into view.
  const tapTarget = await list.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const option = document.elementFromPoint(x, y).closest('[role="option"]');

    return {
      x,
      y,
      code: option.querySelector(".country-option-code").textContent,
    };
  });

  await dispatchTouchTap(session, {
    x: tapTarget.x,
    y: tapTarget.y,
  });

  await expect(list).toBeHidden();
  await expect(page.locator("#output-name")).toHaveText(
    `${tapTarget.code}.svg`,
  );
});

// Holds the raster encoding open so the next format can be selected while an
// export is still pending.
async function deferRasterEncoding(page) {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.toBlob;

    window.__pendingEncodings = [];
    window.__releaseEncoding = () => {
      const pending = window.__pendingEncodings.shift();
      pending?.();
    };

    HTMLCanvasElement.prototype.toBlob = function deferredToBlob(...args) {
      window.__pendingEncodings.push(() => original.apply(this, args));
    };
  });
}

test("a raster download reports the file it captured, not the next format", async ({
  page,
}) => {
  await installCatalogRoute(page, [{ ok: true }]);
  await installFlagRoute(page);
  await deferRasterEncoding(page);
  await openApp(page);

  await selectCountry(page, "Brazil", "BR");

  const status = page.locator("#status-message");
  const outputName = page.locator("#output-name");

  for (const step of [
    { from: "PNG", to: "JPG" },
    { from: "JPG", to: "PNG" },
  ]) {
    const started = step.from.toLowerCase();
    const next = step.to.toLowerCase();

    await page.getByLabel(step.from).check();
    await expect(outputName).toHaveText(`BR.${started}`);

    const downloadPromise = page.waitForEvent("download");

    await page.locator("#download-button").click();
    await expect(status).toHaveText(`Preparing BR.${started}...`);

    await page.getByLabel(step.to).check();
    await expect(outputName).toHaveText(`BR.${next}`);

    await page.evaluate(() => window.__releaseEncoding());

    const download = await downloadPromise;

    expect(download.suggestedFilename()).toBe(`BR.${started}`);
    await expect(status).toHaveText(`Downloaded BR.${started}.`);
    await expect(outputName).toHaveText(`BR.${next}`);
  }

  await page.getByLabel("SVG").check();
});

test("a rejected clipboard copy reports failure and leaves downloads working", async ({
  page,
}) => {
  await installCatalogRoute(page, [{ ok: true }]);
  await installFlagRoute(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });

    document.execCommand = () => false;
  });
  await openApp(page);

  await selectCountry(page, "Brazil", "BR");

  await page.locator("#copy-button").click();

  await expect(page.locator("#status-message")).toHaveText(
    "The SVG could not be copied in this browser.",
  );
  await expect(page.locator("#status-message")).toHaveAttribute(
    "data-state",
    "error",
  );
  await expect(page.locator("body > textarea")).toHaveCount(0);

  await expect(page.locator("#download-button")).toBeEnabled();

  const download = await downloadCurrentFile(page);

  expect(download.suggestedFilename()).toBe("BR.svg");
});

test("the background palette is one exclusive radio group with decorative thumbnails", async ({
  page,
}) => {
  await installCatalogRoute(page, [{ ok: true }]);
  await installFlagRoute(page);
  await openApp(page);

  await selectCountry(page, "Brazil", "BR");

  const group = page.locator('#palette-options [role="radiogroup"]');
  const inputs = paletteInputs(page);

  await expect(group).toHaveAttribute("aria-labelledby", "palette-title");
  await expect(inputs).toHaveCount(3);
  await expect(inputs.nth(0)).toBeChecked();

  const names = await inputs.evaluateAll((elements) =>
    elements.map((element) => element.name),
  );

  expect(new Set(names).size).toBe(1);

  const accessibleNames = await page
    .locator(".palette-option")
    .evaluateAll((elements) =>
      elements.map((element) =>
        element.textContent.replace(/\s+/g, " ").trim(),
      ),
    );

  const hexes = await getPaletteHexes(page);

  accessibleNames.forEach((name, index) => {
    expect(name).toContain(hexes[index]);
  });

  // Every thumbnail repeats the main preview, so only the preview should reach
  // the accessibility tree as an image.
  const exposedImages = await page
    .locator("svg[role='img']")
    .evaluateAll(
      (elements) =>
        elements.filter((element) => !element.closest("[aria-hidden='true']"))
          .length,
    );

  expect(exposedImages).toBe(1);
  await expect(page.locator("#preview-canvas > svg")).toHaveAttribute(
    "role",
    "img",
  );

  // Arrow keys move a native radio group's selection and must move the preview.
  await inputs.nth(0).focus();
  await page.keyboard.press("ArrowRight");

  await expect(inputs.nth(1)).toBeChecked();
  await expect(page.locator("#selected-color")).toHaveText(hexes[1]);
  await expect(page.locator("#preview-canvas > svg rect")).toHaveAttribute(
    "fill",
    hexes[1],
  );

  await page.keyboard.press("ArrowLeft");

  await expect(inputs.nth(0)).toBeChecked();
  await expect(page.locator("#selected-color")).toHaveText(hexes[0]);

  await page.locator(".palette-option").nth(2).click();

  await expect(inputs.nth(2)).toBeChecked();
  await expect(inputs.nth(0)).not.toBeChecked();
  await expect(page.locator("#selected-color")).toHaveText(hexes[2]);

  const checkedCount = await inputs.evaluateAll(
    (elements) => elements.filter((element) => element.checked).length,
  );

  expect(checkedCount).toBe(1);

  // The format control is the same exclusive-choice card, sharing one visual base.
  const cardBases = await page.locator(".choice-card").evaluateAll((elements) =>
    elements.map((element) => {
      const style = getComputedStyle(element);

      return `${style.borderRadius}|${style.borderTopWidth}|${style.minHeight}`;
    }),
  );

  expect(new Set(cardBases).size).toBe(1);
  expect(cardBases.length).toBe(6);
});

test("a reload reuses the cached catalog instead of refetching the source", async ({
  page,
}) => {
  const tracker = await installCatalogRoute(page, [{ ok: true }]);

  await openApp(page);
  await expect(page.locator("#country-status")).toHaveText("Countries loaded.");
  expect(tracker.attempts).toBe(1);

  await page.reload({ waitUntil: "networkidle" });

  await expect(page.locator("#country-search")).toBeEnabled();
  await expect(page.locator("#country-status")).toHaveText("Countries loaded.");
  expect(tracker.attempts).toBe(1);

  const cached = await page.evaluate(() => {
    const raw = sessionStorage.getItem("country-badge.country-catalog.v2");
    const record = JSON.parse(raw);

    return {
      schemaVersion: record.schemaVersion,
      keys: Object.keys(record.countries[0]).sort(),
    };
  });

  expect(cached.schemaVersion).toBe(2);
  expect(cached.keys).toEqual([
    "altSpellings",
    "code",
    "emoji",
    "flagUrl",
    "name",
    "officialName",
    "population",
    "searchTerms",
  ]);

  await searchCountry(page, "Brazil");
  await expect(
    page.locator("#country-options [role='option']").first(),
  ).toContainText("BR");
});

const FLAG_SVG_BODY = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2">
  <rect width="3" height="2" fill="#009739"/>
  <rect width="1" height="2" fill="#FEDD00"/>
</svg>`;

// Serves flags from a local plan, so an in-flight generation can be held open
// and released at an exact point in the test.
async function installFlagPlanRoute(page, plan) {
  const tracker = { attempts: 0 };

  await page.route(FLAG_PATTERN, async (route) => {
    const step = plan[Math.min(tracker.attempts, plan.length - 1)];

    tracker.attempts += 1;

    if (step.gate) {
      await step.gate;
    }

    if (step.ok) {
      await route.fulfill({
        status: 200,
        contentType: "image/svg+xml",
        body: FLAG_SVG_BODY,
      });

      return;
    }

    await route.abort("failed");
  });

  return tracker;
}

async function startGeneration(page, query, code) {
  await searchCountry(page, query);

  const option = page
    .locator("#country-options [role='option']")
    .filter({ hasText: code })
    .first();

  await expect(option).toBeVisible();
  await option.click();
}

async function expectIdlePaletteSection(page) {
  await expect(page.locator("#loading-state")).toBeHidden();
  await expect(page.locator("#loading-state")).toHaveAttribute(
    "aria-hidden",
    "true",
  );
  await expect(page.locator(".palette-notice")).toHaveAttribute(
    "data-state",
    "idle",
  );
  await expect(page.locator("#selected-country")).toHaveText("None");
  await expect(page.locator("#download-button")).toBeDisabled();
  await expect(page.locator("#copy-button")).toBeDisabled();
  await expect(page.locator("#output-name")).toHaveText("--");
}

test("cancelling an in-flight generation returns the palette section to idle", async ({
  page,
}) => {
  await installCatalogRoute(page, [{ ok: true }]);

  const held = createGate();

  await installFlagPlanRoute(page, [{ ok: true, gate: held.promise }]);
  await openApp(page);

  await startGeneration(page, "Brazil", "BR");

  await expect(page.locator("#loading-state")).toBeVisible();
  await expect(page.locator(".palette-notice")).toHaveAttribute(
    "data-state",
    "loading",
  );
  await expect(page.locator(".palette-notice")).toContainText(
    "Building Brazil's palette...",
  );

  await page.locator("#clear-search").click();

  await expectIdlePaletteSection(page);

  held.release();

  // The superseded request must not resurrect the cancelled generation.
  // timing-independent: the wait proves an absence; a slower stale reply can only make this pass, never fail.
  await page.waitForTimeout(250);
  await expectIdlePaletteSection(page);
});

test("editing a selected country during generation cancels it and warns", async ({
  page,
}) => {
  await installCatalogRoute(page, [{ ok: true }]);

  const held = createGate();

  await installFlagPlanRoute(page, [{ ok: true, gate: held.promise }]);
  await openApp(page);

  await startGeneration(page, "Brazil", "BR");
  await expect(page.locator("#loading-state")).toBeVisible();

  await page.locator("#country-search").pressSequentially("x");

  await expect(page.locator("#loading-state")).toBeHidden();
  await expect(page.locator(".palette-notice")).toHaveAttribute(
    "data-state",
    "idle",
  );
  await expect(page.locator("#selected-country")).toHaveText("None");
  await expect(page.locator("#status-message")).toHaveText(
    "Select a listed country before generating a badge.",
  );
  await expect(page.locator("#download-button")).toBeDisabled();

  held.release();
  // timing-independent: the wait proves an absence; a slower stale reply can only make this pass, never fail.
  await page.waitForTimeout(250);

  await expect(page.locator("#loading-state")).toBeHidden();
  await expect(page.locator("#selected-country")).toHaveText("None");
});

test("a stale generation cannot overwrite the country that replaced it", async ({
  page,
}) => {
  await installCatalogRoute(page, [{ ok: true }]);

  const stale = createGate();

  await installFlagPlanRoute(page, [
    { ok: true, gate: stale.promise },
    { ok: true },
  ]);
  await openApp(page);

  await startGeneration(page, "Brazil", "BR");
  await expect(page.locator("#loading-state")).toBeVisible();

  await page.locator("#clear-search").click();
  await startGeneration(page, "Paraguay", "PY");

  await expect(page.locator(".palette-option")).toHaveCount(3);
  await expect(page.locator("#output-name")).toHaveText("PY.svg");

  const paletteBefore = await getPaletteHexes(page);

  stale.release();
  // timing-independent: the wait proves an absence; a slower stale reply can only make this pass, never fail.
  await page.waitForTimeout(250);

  await expect(page.locator("#selected-country")).toHaveText("Paraguay");
  await expect(page.locator("#output-name")).toHaveText("PY.svg");
  await expect(page.locator("#status-message")).toHaveText(
    "PY palette is ready.",
  );
  await expect(page.locator("#loading-state")).toBeHidden();
  expect(await getPaletteHexes(page)).toEqual(paletteBefore);
});

test("a failed generation stays retryable in the palette section", async ({
  page,
}) => {
  await installCatalogRoute(page, [{ ok: true }]);
  await installFlagPlanRoute(page, [
    { ok: false },
    { ok: false },
    { ok: true },
  ]);
  await openApp(page);

  await startGeneration(page, "Brazil", "BR");

  const notice = page.locator(".palette-notice");
  const retry = page.locator("#palette-retry");

  await expect(notice).toHaveAttribute("data-state", "error");
  await expect(notice).toContainText("BR");
  await expect(retry).toBeVisible();
  await expect(page.locator("#loading-state")).toBeHidden();
  await expect(page.locator("#download-button")).toBeDisabled();
  await expect(page.locator("#copy-button")).toBeDisabled();
  await expect(page.locator("#selected-country")).toHaveText("Brazil");
  await expect(page.locator("#status-message")).toHaveAttribute(
    "data-state",
    "error",
  );

  // The failure surface must be reachable without leaving the viewport.
  await expect(notice).toBeInViewport();

  await retry.focus();
  await retry.click();

  await expect(notice).toHaveAttribute("data-state", "error");
  await expect(retry).toBeVisible();
  await expect(page.locator("#selected-country")).toHaveText("Brazil");
  await expect(retry).toBeFocused();

  await retry.click();

  await expect(page.locator(".palette-option")).toHaveCount(3);
  await expect(page.locator("#output-name")).toHaveText("BR.svg");
  await expect(page.locator("#download-button")).toBeEnabled();
  await expect(page.locator("#copy-button")).toBeEnabled();
  await expect(page.locator("#status-message")).toHaveText(
    "BR palette is ready.",
  );
  await expect(page.locator("#loading-state")).toBeHidden();
});

test("a palette retry does not steal focus the user moved elsewhere", async ({
  page,
}) => {
  await installCatalogRoute(page, [{ ok: true }]);

  const second = createGate();

  await installFlagPlanRoute(page, [
    { ok: false },
    { ok: false, gate: second.promise },
  ]);
  await openApp(page);

  await startGeneration(page, "Brazil", "BR");

  const retry = page.locator("#palette-retry");

  await retry.focus();
  await retry.click();

  await page.locator("#country-search").focus();

  second.release();

  await expect(page.locator(".palette-notice")).toHaveAttribute(
    "data-state",
    "error",
  );
  await expect(page.locator("#country-search")).toBeFocused();
});

// Integration through the public facade: SVG decode and canvas sampling are
// browser-only, so these fixtures pin the exact ordered result the extracted
// sampler and policy must keep producing. The selection branches themselves
// are covered without a browser in tests/unit/palette-policy.test.js.
const SAMPLED_FLAG_FIXTURES = {
  tricolorHorizontal: {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 3"><rect width="3" height="1" fill="#D52B1E"/><rect y="1" width="3" height="1" fill="#F9E300"/><rect y="2" width="3" height="1" fill="#007934"/></svg>`,
    hexes: ["#FACC15", "#22C55E", "#EF4444"],
  },
  tricolorVertical: {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2"><rect width="1" height="2" fill="#0055A4"/><rect x="1" width="1" height="2" fill="#FFFFFF"/><rect x="2" width="1" height="2" fill="#EF4135"/></svg>`,
    hexes: ["#E0F2FE", "#EF4444", "#22D3EE"],
  },
  allWhite: {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2"><rect width="3" height="2" fill="#FFFFFF"/></svg>`,
    hexes: ["#EFF6FF", "#FACC15", "#4ADE80"],
  },
  allBlack: {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2"><rect width="3" height="2" fill="#000000"/></svg>`,
    hexes: ["#EFF6FF", "#FACC15", "#4ADE80"],
  },
  singleGreen: {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2"><rect width="3" height="2" fill="#009739"/></svg>`,
    hexes: ["#22C55E", "#D9F99D", "#FEF3C7"],
  },
  twoBlueYellow: {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2"><rect width="3" height="1" fill="#0057B7"/><rect y="1" width="3" height="1" fill="#FFD700"/></svg>`,
    // The third option was #FEFCE8, 0.059 from the second: it read as a
    // duplicate, so the policy now picks the deep gold (#39).
    hexes: ["#FACC15", "#E0F2FE", "#D97706"],
  },
  fourColors: {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 2"><rect width="1" height="2" fill="#7C3AED"/><rect x="1" width="1" height="2" fill="#0D9488"/><rect x="2" width="1" height="2" fill="#F97316"/><rect x="3" width="1" height="2" fill="#DB2777"/></svg>`,
    hexes: ["#F97316", "#60A5FA", "#2DD4BF"],
  },
};

test("sampling a flag through the facade keeps its exact ordered palette", async ({
  page,
}) => {
  await openApp(page);

  const sampled = await page.evaluate(async (fixtures) => {
    const { createDeterministicPalette } = await import("./js/palette.js");
    const result = {};

    for (const [name, fixture] of Object.entries(fixtures)) {
      result[name] = (await createDeterministicPalette(fixture.svg)).map(
        (option) => option.hex,
      );
    }

    return result;
  }, SAMPLED_FLAG_FIXTURES);

  for (const [name, fixture] of Object.entries(SAMPLED_FLAG_FIXTURES)) {
    expect(sampled[name], name).toEqual(fixture.hexes);
  }
});

test("a flag the browser cannot decode fails instead of returning a palette", async ({
  page,
}) => {
  await openApp(page);

  const outcome = await page.evaluate(async () => {
    const { createDeterministicPalette } = await import("./js/palette.js");

    try {
      await createDeterministicPalette("not an svg at all");
      return "resolved";
    } catch (error) {
      return error.message;
    }
  });

  expect(outcome).toMatch(/could not be prepared|could not be processed/);
});

// A flag of the same order of magnitude as the largest real one (Ecuador's is
// ~217 kB), generated locally so the measurement never depends on a CDN.
function createLargeFlagSvg() {
  const parts = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800">',
    '<rect width="1200" height="800" fill="#FFDD00"/>',
    '<rect y="400" width="1200" height="200" fill="#0033A0"/>',
    '<rect y="600" width="1200" height="200" fill="#CE1126"/>',
  ];

  for (let index = 0; parts.join("").length < 210_000; index += 1) {
    const x = 380 + (index % 90) * 0.5;
    const y = 300 + Math.floor(index / 90) * 0.5;

    parts.push(
      `<path d="M ${x.toFixed(2)} ${y.toFixed(2)} l 4.25 2.5 l -1.5 4.75 l -5.5 0 l -1.5 -4.75 z" fill="#8B5A2B" fill-opacity="0.85" stroke="#3A2A16" stroke-width="0.3"/>`,
    );
  }

  parts.push("</svg>");

  return parts.join("");
}

// Records scripting and DOM work only: the assets are already cached, so no
// network is involved, and the window ends when the third option exists rather
// than at the next animation frame.
async function measureCachedSelection(page, optionLocator) {
  await page.evaluate(() => {
    window.__perf = { start: 0, end: 0, longTasks: [] };

    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__perf.longTasks.push(entry.duration);
      }
    });

    observer.observe({ entryTypes: ["longtask"] });

    document.addEventListener(
      "pointerdown",
      () => {
        window.__perf.start = performance.now();
      },
      { capture: true, once: true },
    );

    const mutations = new MutationObserver(() => {
      if (
        window.__perf.start > 0 &&
        document.querySelectorAll(".palette-option").length === 3
      ) {
        window.__perf.end = performance.now();
        mutations.disconnect();
      }
    });

    mutations.observe(document.querySelector("#palette-options"), {
      childList: true,
      subtree: true,
    });
  });

  await optionLocator.click();
  await expect(page.locator(".palette-option")).toHaveCount(3);

  return page.evaluate(() => ({
    duration: window.__perf.end - window.__perf.start,
    longestTask: Math.max(0, ...window.__perf.longTasks),
  }));
}

test("a cached country selection stays off the main thread's critical path", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop-1440",
    "One measurement project is enough.",
  );

  await installCatalogRoute(page, [{ ok: true }]);

  const largeFlag = createLargeFlagSvg();

  await page.route(FLAG_PATTERN, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "image/svg+xml",
      body: largeFlag,
    });
  });

  await openApp(page);

  // Warm the country asset cache, then measure the repeat selection.
  await startGeneration(page, "Brazil", "BR");
  await expect(page.locator(".palette-option")).toHaveCount(3);
  await page.locator("#clear-search").click();

  await searchCountry(page, "Brazil");

  const option = page
    .locator("#country-options [role='option']")
    .filter({ hasText: "BR" })
    .first();

  const unthrottled = await measureCachedSelection(page, option);

  await page.locator("#clear-search").click();
  await searchCountry(page, "Brazil");

  const session = await page.context().newCDPSession(page);

  await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });

  const throttled = await measureCachedSelection(
    page,
    page
      .locator("#country-options [role='option']")
      .filter({ hasText: "BR" })
      .first(),
  );

  await session.send("Emulation.setCPUThrottlingRate", { rate: 1 });

  testInfo.annotations.push({
    type: "measurement",
    description: `flag ${largeFlag.length} bytes; 1x ${unthrottled.duration.toFixed(1)} ms (longest task ${unthrottled.longestTask.toFixed(1)} ms); 4x ${throttled.duration.toFixed(1)} ms (longest task ${throttled.longestTask.toFixed(1)} ms)`,
  });

  console.log(
    `PERF flag=${largeFlag.length}B 1x=${unthrottled.duration.toFixed(1)}ms/${unthrottled.longestTask.toFixed(1)}ms 4x=${throttled.duration.toFixed(1)}ms/${throttled.longestTask.toFixed(1)}ms`,
  );

  expect(unthrottled.duration).toBeLessThan(16);
  expect(throttled.longestTask).toBeLessThan(50);
});

test("lightweight thumbnails never leak into the exported output", async ({
  page,
}) => {
  await installCatalogRoute(page, [{ ok: true }]);
  await installFlagRoute(page);
  await openApp(page);

  await selectCountry(page, "Brazil", "BR");

  // The three thumbnails share one runtime flag resource and carry no
  // export-grade payload of their own.
  const thumbnails = await page
    .locator(".palette-thumbnail")
    .evaluateAll((elements) =>
      elements.map((element) => ({
        svgCount: element.querySelectorAll("svg").length,
        source: element.querySelector("img")?.getAttribute("src") ?? "",
        background: element.style.backgroundColor,
      })),
    );

  expect(thumbnails).toHaveLength(3);
  expect(thumbnails.every((thumbnail) => thumbnail.svgCount === 0)).toBe(true);
  expect(new Set(thumbnails.map((thumbnail) => thumbnail.source)).size).toBe(1);
  expect(thumbnails[0].source.startsWith("blob:")).toBe(true);
  expect(
    new Set(thumbnails.map((thumbnail) => thumbnail.background)).size,
  ).toBe(3);

  const hexes = await getPaletteHexes(page);

  await expect(page.locator("#preview-canvas > svg rect")).toHaveAttribute(
    "fill",
    hexes[0],
  );

  const download = await downloadCurrentFile(page);
  const svgText = await import("node:fs/promises").then((fs) =>
    download.path().then((path) => fs.readFile(path, "utf8")),
  );

  expect(svgText).toContain('viewBox="0 0 1024 1024"');
  expect(svgText).toContain("data:image/svg+xml;base64,");
  expect(svgText).not.toContain("blob:");
  expect(svgText).not.toMatch(/href="https?:\/\//);

  const copied = await page.evaluate(async () => {
    const button = document.querySelector("#copy-button");
    let captured = "";

    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value) => {
          captured = value;
        },
      },
      configurable: true,
    });

    button.click();
    await new Promise((resolve) => setTimeout(resolve, 50));

    return captured;
  });

  expect(copied).toContain("data:image/svg+xml;base64,");
  expect(copied).not.toContain("blob:");

  // Switching color recomposes only the selected export.
  await page.locator(".palette-option").nth(2).click();
  await expect(page.locator("#preview-canvas > svg rect")).toHaveAttribute(
    "fill",
    hexes[2],
  );

  const revoked = await page.evaluate(async () => {
    const before = document.querySelector(".palette-thumbnail img").src;

    document.querySelector("#clear-search").click();
    await new Promise((resolve) => setTimeout(resolve, 50));

    const response = await fetch(before).then(
      () => "still-live",
      () => "revoked",
    );

    return response;
  });

  expect(revoked).toBe("revoked");
});

test("the interface stays legible under a dark colour-scheme preference", async ({
  browser,
  viewport,
}) => {
  const context = await browser.newContext({
    viewport,
    colorScheme: "dark",
  });

  const page = await context.newPage();

  try {
    await installCatalogRoute(page, [{ ok: true }]);
    await installFlagRoute(page);
    await openApp(page);
    await selectCountry(page, "Brazil", "BR");

    // The app commits to one light direction through `color-scheme: light`, so
    // a dark preference must not repaint it into an unreadable hybrid.
    const rendered = await page.evaluate(() => {
      const body = getComputedStyle(document.body);
      const panel = getComputedStyle(document.querySelector(".controls-panel"));

      return {
        scheme: getComputedStyle(document.documentElement).colorScheme,
        bodyColor: body.color,
        panelBackground: panel.backgroundColor,
        overflows: document.documentElement.scrollWidth > window.innerWidth,
      };
    });

    expect(rendered.scheme).toBe("light");
    expect(rendered.bodyColor).toBe("rgb(24, 32, 45)");
    expect(rendered.panelBackground).toBe("rgb(255, 255, 255)");
    expect(rendered.overflows).toBe(false);

    await expect(page.locator(".palette-option")).toHaveCount(3);
    await expect(page.locator("#preview-canvas > svg")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("the footer's Report a bug link carries the browser and system", async ({
  page,
}) => {
  await page.goto("/");

  const link = page.getByRole("link", { name: "Report a bug" });
  await expect(link).toBeVisible();

  const href = new URL(await link.getAttribute("href"));
  const userAgent = await page.evaluate(() => navigator.userAgent);

  expect(href.pathname).toBe("/martonpaulo/country-badge/issues/new");
  expect(href.searchParams.get("template")).toBe("bug_report.yml");
  expect(href.searchParams.get("title")).toBe("Country Badge: ");
  expect(href.searchParams.get("system")).toBe(userAgent);
});
