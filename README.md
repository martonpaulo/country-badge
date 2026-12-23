<!-- header:start: written by readme_header.py from product.json; never edit by hand -->

<div align="center">

<img src="site/social-card.jpg" width="100%" alt="Country Badge: square country badges with flag-inspired backgrounds, downloadable as SVG, PNG, or JPG">

# Country Badge

Create square country badges with three deterministic, flag-inspired background colors and download each one as SVG, PNG, or JPG.

<a href="https://countrybadge.martonpaulo.com/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/header/open-in-your-browser-dark.svg"><img src="docs/readme/header/open-in-your-browser-light.svg" height="66" align="middle" alt="Open in your Browser"></picture></a>

<a href="https://github.com/martonpaulo/country-badge/actions/workflows/validate.yml"><img src="https://img.shields.io/github/actions/workflow/status/martonpaulo/country-badge/validate.yml?branch=main&amp;style=flat&amp;labelColor=30363d&amp;label=validate" height="20" alt="validate"></a>
<a href="https://github.com/martonpaulo/country-badge/actions/workflows/browser.yml"><img src="https://img.shields.io/github/actions/workflow/status/martonpaulo/country-badge/browser.yml?branch=main&amp;style=flat&amp;labelColor=30363d&amp;label=browser%20suite" height="20" alt="browser suite"></a>
<a href="https://github.com/martonpaulo/country-badge/actions/workflows/deploy.yml"><img src="https://img.shields.io/github/actions/workflow/status/martonpaulo/country-badge/deploy.yml?branch=main&amp;style=flat&amp;labelColor=30363d&amp;label=deploy" height="20" alt="deploy"></a>

</div>

<!-- header:end -->

Country Badge is a **fully static GitHub Pages app**: search a country, select it from the
accessible combobox, compare the three flag-inspired background colors it offers, and download the
selected **1024 × 1024** badge as SVG, PNG, or JPG. Everything — the search, the palette, the
rasterization and the export — happens **in the browser**.

The colors are **deterministic, never random**. Each one is a curated catalog entry chosen by what
the country's own flag contains, so the same flag and the same catalog always produce the same three
options in the same order. There is **no backend, no account, no analytics and no API key**: the two
remote sources are read directly from the browser and nothing about a visit is stored anywhere but
their own `sessionStorage`.

---

<br />

## 🌱 Quick Start

Requires **Node.js 24** and pnpm, plus network access for the initial country catalog, uncached flags, and the first Playwright browser download.

```bash
git clone https://github.com/martonpaulo/country-badge.git
cd country-badge
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm start
```

[http://localhost:8080](http://localhost:8080)

Do not test the app from `file://`: native ES modules and browser security behavior differ from the deployed site.

<br />

## 🛠 Commands

| Command             | What it does                                                                                                                                                                      |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm validate`     | Run the full gate before a commit: Biome, the unit suite, then the browser suite                                                                                                  |
| `pnpm start`        | Serve `site/` over HTTP on port 8080 (`python3 -m http.server`)                                                                                                                   |
| `pnpm lint`         | Check lint and formatting with Biome, changing nothing                                                                                                                            |
| `pnpm format`       | Run the same checks with every safe fix written to disk                                                                                                                           |
| `pnpm test`         | Run both suites; `validate` is the name to reach for                                                                                                                              |
| `pnpm test:unit`    | Run `node --test` over `tests/unit/`                                                                                                                                              |
| `pnpm test:browser` | Run the Playwright acceptance suite against the Playwright-owned Chromium for Testing build, serving `site/` at the site root on a run-time port so two checkouts can run at once |
| `pnpm social-card`  | Render `design/social-card/social-card.html` into `site/social-card.jpg`, on a Mac                                                                                                |
| `pnpm fonts`        | Rewrite `site/fonts/` from the `@fontsource/*` packages. `pnpm install` runs it through `prepare`, so nobody has to remember                                                      |

Biome is the single linter and formatter, pinned in `devDependencies` and configured in `biome.jsonc` so that each disabled rule carries its reason.

The woff2 files in `site/fonts/` are committed, because the site has no build step and the deploy publishes `site/` as it stands, but they are the output of `pnpm fonts` rather than assets to edit. To move a face or a weight, change the list in `scripts/copy-fonts.mjs` and run it again.

---

<br />

## Features

- Browser-side country search by English name, ISO alpha-2 code, and alternate spellings from the country data source
- Accessible combobox with pointer and keyboard navigation, and touch scrolling in the suggestion list
- Exactly three deterministic color options for each country, exposed as one exclusive radio group
- Pointer and arrow-key selection updates the preview immediately
- In-page recovery for a failed country list or a failed palette
- Manual SVG, PNG, and JPG download using filenames such as `BR.svg`, `BR.png`, and `BR.jpg`
- Copy the current SVG to the clipboard when the browser allows it
- Self-contained exported SVG with embedded flag artwork
- Compact responsive interface for desktop and mobile
- Static HTML, CSS, and native ES modules

<br />

## Deterministic palette

Every background is chosen from a fixed curated catalog of colors declared in `site/js/palette-policy.js`.
The flag decides which catalog entries are chosen, never the color values themselves.

The work is split across three modules: `site/js/palette-sampler.js` reads the flag in the browser and
reports the colors it observed, `site/js/palette-policy.js` decides which curated colors represent them
without touching the DOM, and `site/js/palette.js` is the facade that joins the two.

1. The selected flag SVG is fetched in the browser.
2. The flag is rasterized into a small offscreen canvas sized from its aspect ratio.
3. Every second pixel is sampled, pixels below the alpha threshold are ignored, and the remaining
   channels are quantized into a weighted histogram.
4. Histogram entries are ranked by coverage, near-black and near-white tones are down-ranked,
   saturated tones are favored, perceptually close entries are merged by OKLab distance, and at most
   eighteen source colors are kept.
5. Each source color is classified into a hue family, or into `light` or `dark` when it has too
   little saturation. Saturation-weighted family totals then select up to three target families,
   collapsing near-duplicate families and adding a related family or a light tint when the flag
   yields too few.
6. For each target, the curated candidates of that family and its alternates are scored on family
   match, the family's planned tone order, family weight, proximity to the source colors, contrast
   against them, and a penalty for OKLab closeness to the options already selected.
7. The highest-scoring candidate wins each target, with ties broken by catalog order.

For the same fetched flag asset and the same curated catalog, a country always produces the same
three colors in the same order. No randomness, date, time, locale, user state, backend, or secrets
affect the palette. A result can change when the upstream flag artwork changes, when the curated
catalog is revised, or when a browser rasterizes the same flag differently.

<br />

## Data sources

- Country data: [`world-countries` 5.1.0 via jsDelivr](https://cdn.jsdelivr.net/npm/world-countries@5.1.0/dist/countries.json)
- Country data license: [ODbL](https://cdn.jsdelivr.net/npm/world-countries@5.1.0/LICENSE)
- Flag SVGs: [FlagCDN](https://flagcdn.com/)

Both remote sources are requested directly from the browser, require no API key, and return
CORS-compatible responses. The app does not keep a full country list or flag set in the repository.

<br />

## Privacy and security

- Badge generation and export run entirely in the browser.
- The browser requests country data from jsDelivr and flag SVGs from FlagCDN.
- The app uses `sessionStorage` for the normalized country catalog and up to eight recent country codes.
- The project has no account, analytics, backend, environment variables, API keys, or application secrets.
- Clipboard writes occur only after the user selects **Copy SVG** and remain subject to browser permission.

<br />

## Error behavior

- If country data cannot load, the combobox stays disabled and the page shows an explicit error.
- If a query has no results, the dropdown shows a no-results state.
- Free text is never treated as a valid country.
- If a flag cannot load, is blocked by CORS, or returns malformed SVG, generation fails with an explicit status message.
- If canvas is unavailable, palette generation fails with an explicit status message.
- If image export is unavailable, PNG and JPG downloads fail with an explicit status message.
- If clipboard write is unavailable or blocked, the app reports the copy failure without affecting manual download.

<br />

## Deployment

`.github/workflows/deploy.yml` publishes `site/` to GitHub Pages after `Validate` passes on `main`. The deployment contract is:

- Everything the site serves lives in `site/`, and nothing else does; the URL of a file is its path inside `site/`.
- Keep `site/CNAME` in place.
- Keep all local asset and module paths relative, such as `./js/app.js`.
- Do not add server functions, backend routes, environment variables, API keys, secrets, SSR, or
  routing rewrites.

<br />

## Project contract

See [`docs/product.md`](./docs/product.md) for the product boundary, [`AGENTS.md`](./AGENTS.md) for
repository policy and validation, and [`CONTRIBUTING.md`](./CONTRIBUTING.md) to report a bug or
propose a change.

---

<br />

## Limitations

- The initial country catalog and uncached flags require network access.
- Availability and CORS behavior of the two documented data sources remain external dependencies.
- Browser behavior outside the recorded Chromium acceptance target is unverified.
- The interface commits to one light visual direction; a dark colour-scheme preference is honored
  by keeping the page light rather than by a separate dark theme.

<br />

## License and attribution

[MIT](LICENSE) © 2026 Marton Paulo.

Country data comes from [`world-countries`](https://cdn.jsdelivr.net/npm/world-countries@5.1.0/dist/countries.json) under the [ODbL](https://cdn.jsdelivr.net/npm/world-countries@5.1.0/LICENSE), which keeps its own terms.

Flag artwork comes from [FlagCDN](https://flagcdn.com/), which keeps its own terms.
