# Pole-shift chart checks

From this repository's `public` folder (or the root of a checkout containing its contents):

```sh
node --test tests/pole-shift-star-chart.test.cjs tests/pole-shift-catalogue.test.cjs
```

These tests use only Node's built-in modules. The published chart and catalogue also have no server or external library requirement.

Optional browser checks require Playwright and a browser. Install Playwright in your development environment, or set `PLAYWRIGHT_MODULE` to an existing installation. `PLAYWRIGHT_CHANNEL` defaults to `msedge`; set it to a channel available on your machine.

```sh
node tests/pole-shift-time-browser.cjs
node tests/pole-shift-catalogue-browser.cjs
node tests/pole-shift-catalogue-ui-browser.cjs
```

The catalogue browser check verifies both direct-file and HTTP loading, generates both PDF editions with different map styles, checks preservation of the live controls and canvas, and exercises cancellation and polar-habitat validation. Its PDF samples are written under `output/pdf/catalogue-verification/`. These are test outputs and do not need publishing.

With `pypdf`, `reportlab` and `Pillow` available in Python, inspect the real PDF structures, calculations, palettes and text bounds:

```sh
python tests/verify-catalogue-pdfs.py
```

Render the PDFs with `pdftoppm` for visual review. The seasonal standard PDF has 14 pages (cover, guide, 12 charts), and compact has 6 (cover, guide, 4 charts). One-night navigation has 8 pages (6 charts at two-hour intervals); direction finder has 6 pages (overview, north pole, south pole, star tracks). All preserve the map style. Pole close-ups use a documented 50-degree equidistant cap; other pages retain the selected projection. All timestamps derive from the shifted habitat mean solar clock, including midnight/year rollovers.

The catalogue browser check also downloads northern and southern direction finders and checks pole altitude labels against the shifted latitude. Unit tests check circumpolar classification against a sampled full rotation, polar projection geometry, date validation, shared direction-page instants, and two-hour night progression. PDF verification checks counts, image uniqueness, UTC/solar metadata and text margins for every edition.

Observation tables are enabled by default and add variable page counts to the base editions above. Tables group named reference stars by UTC instant, paginate all eligible rows, and explicitly report empty results. Browser tests exercise custom altitude/magnitude limits, the field-print preset for every edition, tables-off output and empty tables. Python verification independently recalculates every printed row's altitude and true azimuth from the reference-star coordinates and UTC instant, checks limits and margins, and checks the light field-print palette. Unit tests cover inclusive filter boundaries, undefined zenith azimuth, grouping, pagination and exact altitude-cutoff intersections. The live chart/time-zone browser regression remains separate.

Publish the chart HTML/CSS/JS, `pole-shift-catalogue.js`, the existing `pole-shift-star-chart-assets.js`, and the updated tutorial together. Scripts and tests stay under `public`; generated verification PDFs and PNGs are optional development outputs.

After editing any chart stylesheet or script, run `node scripts/version-pole-chart-page.cjs` from `public` and publish the updated HTML alongside the changed assets. It stamps content-fingerprinted URLs so a new page release does not reuse an older cached asset bundle. Critical hidden-state CSS is also embedded in the HTML, and control visibility is enforced during initialization and generation. The UI browser regression covers old stylesheets, script-loading failures, JavaScript-disabled startup, date/year switching, successful downloads, cancellation and validation failures.
