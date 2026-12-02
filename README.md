# Aditya Patel portfolio

Personal portfolio site: two facades over one content model.

Live at https://adipat2003.github.io/portfolio/. The `Deploy site` GitHub
Actions workflow builds and publishes the Next.js static export on every push
to `main`; the committed Python-rendered files in the repo root are the
documented rollback path (flip the Pages build type back to `legacy`).
Repository: https://github.com/Adipat2003/portfolio (public).

## Architecture: two facades, one portfolio

The site presents the same content through two facades. Both are first-class; the
toggle lives in the page chrome and is deep-linkable (`#atlas` opens the world
facade directly).

**Facade 1: The Dispatch.** The default view opens with the introduction and
three selected projects, followed by experience, a searchable project index,
skills, education, Chicago, and the portfolio guide. Everything essential is
available through headings and stable URLs.

**Facade 2: The Atlas.** The explorable Chicago world: authored skyline, river,
elevated lines as routes, and projects as stations. Progressive enhancement
only. It never holds information the Dispatch does not, and it degrades to a
static, scrollable view when motion is reduced, permission is denied, or
JavaScript fails.

Why two facades: the Atlas is a memorable front door, but a portfolio has to be
readable, quotable, and indexable. Rather than compromise either, the content
model is built once and rendered twice. The Dispatch is not a fallback; it is a
peer.

## Layout

```text
content/     the content model (single source of truth)
  site.json      introduction, featured slugs, experience, skills, education, impact, and guide examples
  projects.json  sanitized project records; build refuses unsafe ones
  atlas.json     Atlas geometry: landmarks, routes, stations, river, lights
  seasons.json   season boundaries and palettes
  chicago.json   Chicago spots, events, landmark notes
src/          Next.js App Router + TypeScript: typed loaders, both facades,
  detail pages, filter, Atlas components, retrieval, season engine
server/       the Node service: MCP endpoint, ask-model
scripts/      build.py (rollback renderer + --check), verification checks,
  service-check.mjs, art-export.mjs, postbuild.mjs
.github/workflows/deploy.yml   builds and deploys the export to Pages
api/          generated: portfolio.json for agents
llms.txt, robots.txt   generated discovery files
art/          13 authored landmark SVGs (geometry lives in content/atlas.json)
docs/         project-state.md (standing handoff), ai-exposure.md,
  live-data-terms.md, typescript-plan.md
previews/     verification captures (gitignored, local only)
```

Build and verify (full list and explanations in docs/project-state.md):

```bash
npm run typecheck
npm run build                 # next build + postbuild, exports to out/
npm run check:service         # builds server/ and runs the 16-probe service check
node scripts/ask-check.mjs
python3 scripts/build.py --check
```

## Local API secrets

Local runs load `~/.config/portfolio/secrets.env` when it exists. The personal
file is outside this repository, has owner-only permissions, and is never
tracked. `npm run dev`, `npm run build`, `npm run start`, and
`npm run start:service` load it automatically; shell-exported values take
precedence. Node.js 20.12 or newer is required for this local loader.

Supported entries are `CTA_API_KEY` and `NVIDIA_API_KEY` for local values,
plus `CTA_MAPID`, `NVIDIA_MODEL`,
`NEXT_PUBLIC_SERVICE_URL`, and `SERVICE_ALLOWED_ORIGINS`. The frontend calls
the local Node service at `http://localhost:8788`; build and start that service
with `npm run build:service` and `npm run start:service` in another terminal.
Only `npm run start:service` receives the two server keys; Next.js commands
receive the public service URL but not CTA or NVIDIA credentials.
`npm run check:service` intentionally bypasses the file so its no-key fallback
checks remain meaningful. Production keys continue to live in Render.

`/willis-lighting` reads Skydeck's published nightly antenna schedule, using
the Chicago calendar date. The ride uses a neutral mast color when the current
date or a recognized palette is unavailable. Displayed colors describe the
schedule, and the source link is available in both facades.

Never hand-edit generated files; change content and rebuild.

## Content model

One project record shape, rendered by both facades. Each project carries:

- title, one-paragraph summary (plain language, no internal app or team names)
- the problem, what was owned, what was technically interesting, the result
- figures, tags, and the source document the claims come from
- a `public_safe` flag: anything about a current employer's internal systems,
  repositories, or incidents must be marked reviewed before it renders

Figures follow their source hedging. The $4-10M figure is labeled a projection;
hours-saved and report counts are labeled per their source. Nothing gets
upgraded from "projected" to "achieved" in the UI copy.

### Add a project to the Dispatch

1. Add one record to `content/projects.json` with a unique lowercase slug and
   the same fields as the other records. Use reviewed public wording. Keep
   source labels descriptive and retain the kind on every figure. Set
   `public_safe` to `true` after review. The required `line` value (`red` or
   `blue`) supplies the portfolio's accent and works without a station.
2. Leave `content/atlas.json` alone for a Dispatch-only project. The published
   record automatically appears in the project index, at
   `/portfolio/projects/<slug>/`, and in the guide. To feature it, replace one
   slug in `content/site.json` under `featured_projects`.
3. Run `python3 scripts/build.py` to refresh the rollback pages, discovery
   files, and `api/portfolio.json`. Run the checks above and use the browser
   smoke suite to find the project by title and open its detail page.

## Artwork pipeline

Custom art, not stock imagery and not generated imagery.

The Atlas opens in Explore on the Chicago River. Start ride begins the guided
camera tour above the Loop subway. The route goes south on the Blue Line from
Clark/Lake through Washington and Monroe to Jackson, transfers between the two
Jackson stations, then runs north on the Red Line through Monroe to Lake.
Each of the seven stations opens a project card. A two-car train marks the
rider's position, with a walking marker at the Jackson transfer. In Explore,
drag to pan, use the wheel or pinch to zoom, or switch to Orbit in Map view.
Map view also offers landmark focus, tilt and reset. The guided camera follows
page scrolling. Resume ride returns to the selected tour stop or the position
where the ride paused. Simple view opens the illustrated Atlas. The CTA subway
toggle adds other downtown stops. [CTA Blue Line](https://www.transitchicago.com/blueline/)
· [CTA Red Line](https://www.transitchicago.com/redline/)

The downtown city mesh comes from an editable downtown
gen-map preset B export of OpenStreetMap data. Rebuild it with
`python3 scripts/atlas-river-mesh.py /path/to/gen-map-export.zip`. The geometry
uses a level river and simplified land grade, with approximate bridge decks
based on published closed clearances. Nearby buildings use mapped footprints
and approximate materials. Willis Tower, Marina City, and select Loop façades
use architectural references. [OpenStreetMap attribution](https://www.openstreetmap.org/copyright)
· [USCG Light List](https://www.navcen.uscg.gov/sites/default/files/pdf/lightLists/LightList_V5_2024.pdf)
· [Skydeck architecture guide](https://theskydeck.com/wp-content/uploads/2020/03/The-Hows-Whats-and-Wows-of-Willis-Tower-A-Guide-For-Teachers.pdf)
· [Bertrand Goldberg's Marina City archive](https://bertrandgoldberg.org/projects/marina-city/)

Explore also includes a two-area 3D pilot west and south of downtown. West Loop
and Near South Side load separately as you pan toward them. The guided ride
uses the downtown mesh. The pilot uses simplified OpenStreetMap streets and
building footprints, estimated building heights, and the same level land and
water datum. Elevation rasters and raw source features are excluded. The two
preset B inputs come from the 2026-11-30 Illinois OpenStreetMap snapshot.

| Pilot area | Source archive | Packed size | Triangles |
| --- | --- | ---: | ---: |
| West Loop | `chicago-r07-c06.zip` | 101,234 bytes | 7,996 |
| Near South Side | `chicago-r06-c07.zip` | 98,584 bytes | 7,999 |

Rebuild the pilot with
`python3 scripts/atlas-neighborhood-mesh.py /path/to/Chicago-3D-genmap /path/to/original-downtown-export.zip`.
Pass `--check` to compare a fresh export with the checked-in assets. The
importer places both source grids in the downtown frame, clips surface
triangles to adjoining bounds, and reserves downtown building IDs before
selecting new footprints. The two pilot tiles cover only their published
rectangles. Street density and available building detail vary between areas.
[OpenStreetMap attribution and ODbL terms](https://www.openstreetmap.org/copyright)

The inline scene uses Chicago time for the sun and moon, seasonal foliage
estimates, and the latest available station observation from Chicago
Midway. Open Conditions to preview Chicago hours, weather, and seasons. The
panel identifies previews and keeps the observation timestamp visible. Back to
now restores the current scene. Building windows use a simulated light pattern
and Willis antenna colors follow the published
schedule when available. [NWS observations](https://www.weather.gov/documentation/services-web-api)
· [JPL ephemeris verification](https://ssd.jpl.nasa.gov/horizons/manual.html)

1. **Named landmarks as authored SVG.** Willis Tower's bundled setbacks, the
   Hancock's tapered cross-braced body, Marina City's corncob cylinders, and the
   rest are hand-placed path data in `content/atlas.json`, each entry naming its
   source building and identifying feature. Recognizable massing matters more
   than detail at silhouette scale.
2. **Routes and stations from data.** Line paths, station anchors, and labels
   render to SVG from the same file, so the map is diffable source rather than a
   mystery image, and the same data can flatten into the accessible text view.
3. **Atmosphere kept cheap and optional.** Dusk gradients, window lights, and the
   river are CSS and static SVG. Any heavier effect is opt-in and
   reduced-motion aware.

## AI and agent friendliness

Three layers, in the order they matter:

1. **Plain semantic HTML.** Landmarks, headings, list semantics, real links,
   visible focus, and text equivalents. Works with JavaScript disabled.
2. **A machine-readable content API.** `api/portfolio.json` returns the same
   project records the page renders with a content hash, so any agent can read
   the portfolio without a browser.
3. **A read-only MCP endpoint.** The `server/` TypeScript service exposes the
   portfolio as structured tools (`list_projects`, `get_project`,
   `get_impact_figures`, `get_artwork_provenance`, `ask`). Streamable HTTP
   transport per the MCP specification revision 2026-07-28, Node standard
   library only, Origin validation, per-route rate limiting, plus an NWS
   weather proxy for the Chicago layer and an optional, env-gated model
   polish layer. Implementation and verification status live in
   `docs/ai-exposure.md`; it runs locally until a public host is chosen.

The `ask` tool is grounded: it answers from the portfolio records and cites the
source for each claim. It does not invent figures, and it declines when the
records do not support a claim.

## Stack

Dependencies are pinned to the approved set (next, react, react-dom, zod,
typescript, @types/*); anything else needs explicit approval:

- Next.js App Router + React + TypeScript, statically exported; the Actions
  workflow publishes the export to GitHub Pages
- The `server/` Node service uses the Node standard library plus zod only
- Hand-authored SVG artwork; no image model output, no stock imagery
- `scripts/build.py` stays as the zero-dependency rollback renderer and the
  committed-artifact check

## Workflow

Global codex instructions live at `~/.codex/AGENTS.md` and are loaded for
implementation work. Repository instructions for agents live in `AGENTS.md`.

Roadmap work is tracked as GitHub issues (1 through 6). Site changes land on
`main` through branches and pull requests; the initial bootstrap commit is the
only direct push. Verify the live Pages URL after any merge that changes the
site.

## CTA rail network

Atlas opens with the scenic portfolio ride, followed by a full-screen, read-only rail
network from CTA's published GTFS package. Station labels and details appear on
selection; official disruptions and a sourced transit guide open on demand.
Route filters, arrivals and real train positions share the Node proxy; the static network stays available when a feed fails.
Project connections are editorial navigation, not work-location claims.

The geographic map progressively enhances the bundled flat SVG with MapLibre
and an OpenFreeMap vector style after map entry. A style or WebGL failure keeps
the local reference map, routes, stations, food places and feed controls usable,
shows an explicit fallback message, and disables the 3D control. The citywide
map offers Chicago and Loop presets, pan and zoom, 3D rotation and tilt, and a
reset to the citywide view. The Citywide map button carries a selected downtown
landmark into the larger map. Use the back arrow to return downtown.

### Browser validation

`scripts/playwright/smoke.mjs` deliberately aborts OpenFreeMap requests,
including the style request, and blocks the former OSM raster tile endpoint.
It tests the local SVG fallback, its unavailable message and disabled 3D
control without requesting public tiles. Existing geographic, food, viewport,
interaction and live-feed checks run against that fallback. Successful vector
rendering and 2D/3D behavior belong to the separate fixture-based vector test;
a passing smoke suite alone does not verify the MapLibre success path.

Build the site with a nonempty `NEXT_PUBLIC_SERVICE_URL` to exercise the
existing transit fixtures. Without it, the application does not request the
mocked alerts or guide endpoints, so those checks cannot pass. Use an already
cached Playwright CLI on `PATH`, without installing dependencies:

```sh
BASE_URL=http://127.0.0.1:3000/portfolio/ \
  SCREENSHOT_DIR=previews/map-smoke \
  node scripts/playwright/smoke.mjs
```

Set `NETWORK_ONLY=1` for focused map checks. The unfiltered command remains the
full validation path, including the nine-viewport ride matrix, keyboard,
reduced-motion, no-JavaScript, Dispatch and phone touch checks. See
`scripts/playwright/README.md` for the broader browser-check workflow.

Regenerate the network from an official ZIP kept outside the repository:

```sh
python3.14 scripts/build-cta-network.py /tmp/cta-google-transit.zip --retrieved-on 2026-10-27
python3.14 scripts/build-cta-network.py /tmp/cta-google-transit.zip --retrieved-on 2026-10-27 --check
```

Use the actual retrieval date when updating the package. Source, package date,
archive SHA, projection, service dates and simplification method live in the
JSON metadata. The converter uses only Python's standard library. `/positions`
polls CTA server-side with a 15-second cache, `/transit-alerts` caches official
route status for 60 seconds, and station arrivals have their own cache. All
three coalesce concurrent cold requests. `/disruptions` caches active detailed
CTA notices for 60 seconds. `/ask-transit` uses the existing model connection to
select current evidence records and returns their exact text with source links
and check times. It stores no visitor reports or question history. Never commit
the source ZIP or keys.
