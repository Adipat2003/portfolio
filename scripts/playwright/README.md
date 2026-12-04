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
requests it tests. The production build also avoids the duplicate effect setup
that Next.js uses in development, so the single-poll assertion is meaningful.

The script checks keyboard focus visibility, the no-JavaScript Dispatch view,
reduced-motion behavior, Atlas deep-link and facade state, all nine ride-stage
geometries from `AGENTS.md` at mid-ride in both 3D and Simple view, native wheel steps and idle camera work,
touch station settling and wheel steps that stop between stations, station and stop jumps, keyboard landmark
selection/release, the terminal's sourced answer, Skip the ride, Dispatch
search and tag filters, project details and return navigation, phone ride swipes and trip-strip
touch scrolling, horizontal overflow, and uncaught browser errors. It prints
the measured matrix as JSON for use in a PR body. Keep the viewport list and
assertions aligned with the invariants in the repository's `AGENTS.md`.
To save viewport JPEGs for visual review, set `SCREENSHOT_DIR=.preview-browser`
before the same command. Captures use CDP viewport screenshots and include
Dispatch, the nine Atlas sizes, and terminal views at desktop, short laptop,
and phone sizes. Use a configured `NEXT_PUBLIC_SERVICE_URL` at build time to
exercise the CTA board: selection waits for live, empty, or unavailable data,
and controlled responses verify loading, scheduled/delayed, empty and failure
states without depending on current train service.

After a site merge, run the production spot check with cache disabled:

```sh
BASE_URL=https://adipat2003.github.io/portfolio/ SPOT_CHECK=1 npm exec --yes --package=playwright@1.64.1 -- node scripts/playwright/smoke.mjs
```

This uses the same geometry assertions at 1920x1080, 1280x600, and 390x844.

The suite verifies scenic-first ordering and a full-screen CTA ending with eight
routes and 143 stations. It checks station words are hidden until selection,
route filtering, search, on-demand panels, 44 px controls, Escape/focus return,
read-only official alerts and sourced transit-guide fixtures. Map geometry is
checked at desktop, short-laptop, tablet, phone and 320x740 widths. The positions
fixtures verify one poll, real-fix movement, reduced motion and honest fallback.
Skyline checks cover the authored silhouettes and inline WebGL riverfront.
At all nine viewports the rendered landmark must clear the trip strip and
controls and remain prominent. The opening scene is checked for automatic zoom, reduced-motion bypass,
mouse and touch panning, and camera restoration through Simple view and Explore.
The 3D ride checks native scrolling, the project cards on both Jackson platforms,
and a moving train. It enters exploration with mouse drag, station selection,
and a two-finger pan and pinch. It verifies that the train holds position during
a free pan and Resume ride restores a selected project station. The wheel and a
one-finger vertical swipe operate the camera in Explore and advance the scroll
ride when the guide is active. It combines snow, winter,
and night before changing only time, then verifies Back to now restores current
conditions.
The suite exercises a full rotation,
keyboard tilt and zoom, mouse and touch drags, wheel scrolling back into the
ride, phone orientation, visible focus and focus return. Controlled Skydeck
and Midway responses verify the schedule and live conditions. The suite also
exercises daylight, blue-hour, snow and fall previews, focuses Marina City,
and forces the illustrated fallback with reduced motion.
Desktop and phone captures also cover Dispatch sections and project details.

To run only the map checks during development, set `NETWORK_ONLY=1` with the
same command. Full validation still requires the unfiltered suite.

The geographic-map checks also verify bundled water, park and street layers,
interruptible camera movement, immediate keyboard and reduced-motion camera
changes, and the absence of extra position polls during navigation.

Street tile requests are always intercepted with local fixtures in automated
checks, including production checks. Do not remove this interception to capture
real tiles with headless pan/zoom runs. The OSM tile policy prohibits those scans.
Review actual street coverage through a native browser during normal viewing.
`#map` is the direct map entry. Public food source labels, clusters, selection,
layer toggles and tile-failure fallback are checked alongside the CTA flows.

Use `ATLAS_HANDOFF=1` to isolate the downtown-to-citywide checks. They cover
wheel zoom, a touch drag past downtown, and keyboard zoom with a delayed
vector style. The suite verifies position, scale, bearing, reduced motion and
keyboard focus through the transition.

Set `ATLAS_NEIGHBORHOODS=1` for the isolated West Loop and Near South Side
pilot check. It verifies that Dispatch makes no mesh requests, loads each
pilot mesh once across its cutline, and captures desktop and phone viewport
views when `SCREENSHOT_DIR` is set. Add `ATLAS_ENGINE=chrome` to use normal
local Chrome. The same alternating-key pan runs three times per view with
fixed clear daylight, and the output reports the renderer and frame
intervals for downtown and the pilot. Phone viewport numbers come from the
browser and GPU running the check.

Use the fixed Atlas compositions for visual comparisons and frame sampling:

```sh
ATLAS_SCENES=1 ATLAS_ENGINE=chrome SCREENSHOT_DIR=.preview-browser/reference npm exec --yes --package=playwright@1.64.1 -- node scripts/playwright/smoke.mjs
```

Use `ATLAS_ENGINE=webkit` after installing WebKit with the same pinned Playwright
CLI, or omit the engine for headless Chromium. The scene pass keeps the camera
fixed through each weather and time comparison. It reports animation-frame
intervals for three runs of the same ride input. These intervals measure
presentation cadence, including browser and device load.
