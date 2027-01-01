# Browser Smoke Checks

This directory contains a reusable Playwright smoke check for the portfolio. It
does not add Playwright to the app's dependencies. It obtains a pinned Playwright
CLI through `npm exec` and expects the site to be running locally.

Start the site in one terminal:

```sh
npm run dev
```

Install Chromium once for the pinned Playwright version:

```sh
npm exec --yes --package=playwright@1.64.1 -- playwright install chromium
```

Run the checks in another terminal:

```sh
npm exec --yes --package=playwright@1.64.1 -- node scripts/playwright/smoke.mjs
```

The default URL is `http://localhost:3000/portfolio/`. To check just the Dispatch
footer separator at phone and desktop widths, run:

```sh
npm exec --yes --package=playwright@1.64.1 -- node scripts/playwright/footer-divider.mjs
```

Override `BASE_URL` for either script when the development server uses another
port:

```sh
BASE_URL=http://localhost:3001/portfolio/ npm exec --yes --package=playwright@1.64.1 -- node scripts/playwright/smoke.mjs
```

For the full run against a Pages-format static build, set
`NEXT_PUBLIC_SERVICE_URL` at build time to a local fixture URL, such as
`http://localhost:3000/atlas-fixture`. The browser intercepts the service
arrival requests used in the terminal checks.

The shared guide race and service-fault regressions use
`https://portfolio-qa.invalid` as a browser-intercepted fixture host. Build the
local preview with `NEXT_PUBLIC_SERVICE_URL=https://portfolio-qa.invalid`; the
browser script fulfills every matching request locally. Do not deploy this
fixture build.

The default pass checks the Atlas preview, guided ride and independent free
roam, plus the static Dispatch. It verifies the nine ride stage geometries
in `AGENTS.md` at a settled mid-ride stop. It also exercises the guided wheel
settle, station markers, stop jumps, Jackson transfer, Wells Street Bridge,
route menu and resume, terminal Ask chip and Skip, Dispatch filters and project
navigation, and phone ride swipes and horizontal trip strip drag. It checks
keyboard focus, reduced motion and the illustrated WebGL fallback. With a
configured service URL, controlled responses verify loading, scheduled and
delayed arrivals, empty results and unavailable service.

Set `SCREENSHOT_DIR=.preview-browser` to save viewport JPEGs. The script prints
the measured geometry as JSON for use in the pull request.

Capture the guided Monroe stop in settled Chicago daylight at desktop and phone
sizes, and verify the docked train locator clears the stop marker. The check
also wheels the desktop ride to confirm the locator and TRAIN label return while
the train moves:

```sh
BASE_URL=http://localhost:3000/portfolio/ SCREENSHOT_DIR=.preview-monroe npm exec --yes --package=playwright@1.64.1 -- node scripts/playwright/monroe-visual.mjs
```

After deployment, run the production geometry spot check with cache disabled:

```sh
BASE_URL=https://adipat2003.github.io/portfolio/ SPOT_CHECK=1 npm exec --yes --package=playwright@1.64.1 -- node scripts/playwright/smoke.mjs
```

This runs the guided mid-ride geometry assertions at 1920x1080, 1280x600 and
390x844.

Set `ATLAS_NEIGHBORHOODS=1` for the isolated city exploration check. It verifies that Dispatch makes no mesh requests, loads downtown before the city overview, and fetches each pilot mesh once across its cutline. It pans more than 10 km, visits all four neighborhood presets, checks the detail buffer limit, and returns downtown on desktop and phone. Set `SCREENSHOT_DIR` to capture each view. Add `ATLAS_ENGINE=chrome` to use normal
local Chrome. The same alternating-key pan runs three times per view with
fixed clear daylight, and the output reports the renderer and frame
intervals for downtown and the pilot. Phone viewport numbers come from the
browser and GPU running the check.

Run the separate full-source foliage regression with:

```sh
BASE_URL=http://localhost:3107/portfolio/ npm exec --yes --package=playwright@1.64.1 -- node scripts/playwright/atlas-foliage.mjs
```

This checks phone-class GPU buffer size, full source-tree counts, rapid zoom,
neighborhood buffer eviction, and a missing foliage asset while preserving the
city renderer.

Use the fixed Atlas compositions for visual comparisons and frame sampling:

```sh
ATLAS_SCENES=1 ATLAS_ENGINE=chrome SCREENSHOT_DIR=.preview-browser/reference npm exec --yes --package=playwright@1.64.1 -- node scripts/playwright/smoke.mjs
```

Use `ATLAS_ENGINE=webkit` after installing WebKit with the same pinned Playwright
CLI, or omit the engine for headless Chromium. The scene pass keeps the camera
fixed through each weather and time comparison. It reports animation-frame
intervals for three runs of the same ride input. These intervals measure
presentation cadence, including browser and device load.

For the GitHub Pages asset path and cloud-scale regression, build the static
export and serve its output at `/portfolio/`, then run:

```sh
BASE_URL=http://localhost:4173/portfolio/ SCREENSHOT_DIR=.evidence/art-cloud npm exec --yes --package=playwright@1.64.1 -- node scripts/playwright/atlas-art-cloud.mjs
```

This requests the exact `/portfolio/art/marina-city-east.svg` URL, opens it as
an image, checks the free-roam entity cast, and verifies a stable reduced-motion
canvas frame.
