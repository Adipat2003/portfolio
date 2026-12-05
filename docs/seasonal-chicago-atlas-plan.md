# Seasonal Chicago Atlas plan

Status. Draft plan for review. No implementation changes are included yet.

Branch. feat/seasonal-chicago-atlas

Baseline. origin/main at 1892158. This repository has no branch named master, so main is treated as the requested starting point. The remote could not be refreshed from this sandbox because github.com did not resolve.

Working branch. feat/seasonal-chicago-atlas from local origin/main. Existing feature branches were not edited.

## 1. Problem summary

The current Atlas is dark and gray because the vector basemap uses OpenFreeMap's dark style and the building extrusions use a single blue-gray paint [35][36]. The existing seasonal system changes only a few CSS custom properties on the document root. It does not repaint vector layers, water, streets, parks, buildings, props, landmarks, or interaction states.

The map becomes ready too early. GeographicMap waits for the MapLibre load event and then immediately swaps the local SVG fallback for the vector renderer. MapLibre's load event completes map construction and first rendered frame, while its idle event means rendering and tile loading work have finished, and areTilesLoaded reports whether tiles in the current viewport are loaded from every source [32][34]. The swap needs those readiness signals before it hides the local fallback.

The map edges are visible because the map is constrained to the CTA network bounding box and no sky, fog, or decorative outer envelope masks that constraint. The current renderer also sets renderWorldCopies to false without a generous metropolitan camera envelope or atmospheric horizon.

## 2. Product goal

The Atlas should remain the explorable Chicago portfolio world. It should not become a separate navigation product and it should not hold any project fact that the Dispatch does not already expose.

Four complete seasonal treatments should sit over one shared Chicago world. The shared world keeps transit geometry, station roles, project relationships, geography, landmarks, attribution, and accessible markup stable. The seasonal treatment changes color, water, vegetation, sky, light, props, landmark detail, animations, and copy.

The map should feel continuous while loading. A person should never see a blank canvas, a colored rectangle, a visible tile rectangle, or an obviously hand-authored boundary when they pan or zoom. The local fallback should stay visually credible until the enhanced map has finished the current viewport, then the swap should be imperceptible or a short crossfade.

The four maps should be reachable by keyboard, touch, and pointer. Each seasonal detail item should also exist in readable Dispatch markup so the portfolio surface keeps its accessibility floor.

## 3. Confirmed current architecture

Two facades render one content model. AtlasRide is the scenic portfolio ride, then CtaRailMap mounts the full geographic rail network. This plan should preserve that structure until the open journey questions are answered.

Season state comes from content/seasons.json. SeasonSync emits the season, palette, and river dye window on the document root. Season boundaries are defined in that same content file and are already read by both the Next renderer and the Python static renderer [22].

The vector map is lazy-loaded. MapLibre imports only after map entry, the remote OpenFreeMap style is fetched and normalized, provider extrusions are removed, then local atlas route, station, place, and train layers are added. This separation is correct and should remain [36].

GeographicMap already has workable fallback behavior for unavailable style requests, recoverable tile errors, and WebGL context loss. That behavior should be preserved and extended, not replaced.

## 4. Open product decisions

These are unresolved choices from the request. The rest of the plan uses the recommended default until you change it.

| Decision | Question | Recommended default |
|---|---|---|
| Visual fidelity | Illustrated civic atlas, photorealistic city, or miniature diorama | Illustrated civic atlas with authored 3D massing and recognizable landmark silhouettes |
| Season access | Automatic only, manual only, or both | Chicago's current season by default, plus a manual four-season switcher that is shareable |
| Map flow | One map with variants, map-first journey, or four separate rides | Keep the scenic ride, then open one free-explore map with four seasonal variants |
| Easter egg breadth | Architecture and transit only or a wider Chicago mix | Architecture, public art, transit, music, food, nature, neighborhood history, civic color, and carefully labeled film nods |
| Discoverability | Markers only, mostly hidden, or guide plus progress | Visible close-up markers with a field guide and optional locally stored discovery progress |
| Lighting | Fixed seasonal art direction, live lighting, or both | Fixed seasonal signature lighting for each map |
| Tile host | Public provider, self-hosted tiles, or paid vendor | Start with OpenFreeMap under its public usage terms, normal map rendering, and a local fallback, then measure before considering self-hosting [35][36][37] |
| Audio | Silent or optional ambient sound | No audio in this phase |

No dependency additions are planned. Any true 3D custom landmark package would need a dependency approval and a separate decision.

## 5. Shared Chicago world

One geographic envelope should hold all four variants. The existing network projection and route, station, food, and train layers stay canonical. The seasonal layer stack adds thematic properties and props on top of that world.

The outer envelope should be larger than the current CTA bounding box so the camera does not feel fenced. It should include the lakefront and enough surrounding geography to give the horizon room. A sky and gradient dressing should sit behind the map so the outer frame reads as atmosphere, not as the edge of a model [30][31].

Attribution must remain accurate. Vector streets carry their existing OpenStreetMap, OpenMapTiles, and OpenFreeMap attribution. City geographic context keeps its existing portal attribution and snapshot date. Seasonal art must not imply a live schedule or a surveyed height [35][36].

## 6. Four seasonal themes

### 6.1 Spring, working name River Thaw

Visual idea. The city after the river opens. Pale cold light, wet asphalt, thaw ice, faint green buds, blossom clusters, and a warm interior glow returning to windows. Accent colors are sage, blossom pink, and pale river teal.

Focus. Water changes first. The Chicago River is the foreground subject, not a background groove.

Detail list

| Detail | Interaction and treatment |
|---|---|
| Jackson Park cherry blossoms | Tap the blossom grove for hanami context and a two-week bloom window, with petal motion that respects reduced motion [4] |
| Chicago River dyeing window | A special March dye state on the main river section with a clearly dated March window, never a year-round green claim [22] |
| Spring migration and bird sanctuaries | Montrose and other natural areas show flock markers. Tapping opens migration timing and stewardship context [13] |
| River thaw and ice retreat | Water near the branches loses ice pieces and shifts blue as the theme progresses |
| Lurie Garden and floral gardens | New bulbs and rain-wet gravel paths, with garden regions in bloom [2] |
| Bascule bridges lifting | Bridge props can tilt for a spring parade or boat movement and open the bascule explanation [10] |
| Neighborhood greystone and bungalow front planting | Tiny porch gardens and bud trees on residential blocks [12] |
| Spring ballpark opening context | Spring landmark markers for Chicago ballparks with crowd energy implied by color, not by audio |

Spring palette targets. Sky is light steel blue to pale rose. Water is cold green to wet slate. Land is damp graphite. Vegetation is early lime and sage with a few high-chroma blossom clusters. Interior light is low-contrast warm ivory rather than yellow.

### 6.2 Summer, working name Lakefront Open Line

Visual idea. High-attendance Chicago. The lake is saturated, beaches are visible, parks are deep green, street trees are full, festivals and music feel active, and every CTA color is allowed to be bright. Summer has the longest view distances and the highest contrast.

Focus. Public life and the lakefront.

Detail list

| Detail | Interaction and treatment |
|---|---|
| 22 public beaches and swim season | Beach mats, umbrellas, and safety flags at named beaches. The card can describe the seasonal swim period without pretending to show live conditions [3] |
| Crown Fountain | The fountain has water running, not winter ice. The card can explain the video portrait screens and pool [17] |
| Buckingham Fountain gardens | The Grant Park fountain block is framed by summer planting [2][17] |
| Air and Water Show | North Avenue Beach temporarily gains plane formation and water craft markers in a clear event zone [26] |
| Navy Pier summer fireworks | Fireworks bursts over the pier on a scripted interval, with reduced motion and low-power modes disabling the bursts [23] |
| Millennium Park garden planting | Lurie Garden and park beds are at peak planting with pollinator props [2] |
| Bridge neighborhoods and street life | Summer restaurant, sidewalk seating, and block party props appear at selected neighborhoods [26] |
| Neighborhood music venues | Music markers open genre history and venue context for blues, gospel, house, jazz, and live-music corridors [21] |
| Riverwalk kayaks and water taxis | Water props move along the loop river with gentle paths [11] |
| Architecture cruise context | Cruise marks and bridge details appear near the main river branch [10][11] |

Summer palette targets. Sky is saturated azure to warm haze. Water is clear lake blue to deep indigo. Land is warm concrete and brick. Vegetation is deep green with park saturation. Exposure feels bright, never washed out.

### 6.3 Autumn, working name Copper Routes

Visual idea. The architecture season. Long light from the west, copper and rust palettes, open buildings moving, migration overhead, sidewalk leaves, and quiet river reflections. The city looks clean, structural, and legible.

Focus. City craft, movement through the city, and transition.

Detail list

| Detail | Interaction and treatment |
|---|---|
| Open House Chicago | Selected landmark buildings show open doors, interior cutaway overlays, or floor plan markers during the October festival period [24] |
| Chicago Marathon course | A thin warm route line crosses the map and passes 29 neighborhood markers, with cards that avoid implying a live event [27] |
| Autumn bird migration | Flock routes over the lakefront and calls out Montrose and other natural areas [13] |
| Architecture Center cruise context | Cruise marks and bridge details on the main branch [10][11] |
| Farmers markets and food regions | Market crates and neighborhood food props [26] |
| Historic neighborhoods and bungalows | Copper, rust, and ochre shading on bungalow and greystone blocks [12] |
| Hyde Park lakefront and garden | Jackson Park and garden props shift to harvest tones [46] |
| Humboldt Park and Pilsen art | Mural gates and cultural flags read stronger against fall foliage [41][44] |
| Chinatown garden and gate | Ping Tom Park and mature landscape tones [20][42] |
| Uptown theater district | Theater marquee props light earlier in the season [45] |
| Bronzeville monument corridor | King Drive monument markers and public art [43] |

Autumn palette targets. Sky is amber smoke to violet dusk. Water is deep slate with copper reflections. Land is ochre, brick red, and dry gold. Vegetation uses restrained rust, copper, olive, and cranberry, not a blanket orange city.

### 6.4 Winter, working name Clear Electric

Visual idea. Chicago's winter is not gray and depressing. It is high-contrast light. Snow turns the city white, shadows are cobalt, branches are visible, winter equipment appears, and the lakefront becomes a field of light. Winter has the strongest custom light moment because windows, winter trains, ZooLights, and holiday market huts create warm points against a cold scene [1][25][28].

Focus. Winter light, seasonal service, and interiors as jewels.

Detail list

| Detail | Interaction and treatment |
|---|---|
| CTA Holiday Train | Holiday train appears at marked system moments with its lit silhouette, food-basket history, and Santa flatcar background, clearly described as a seasonal tradition [1] |
| CTA Holiday Bus | Holiday bus marker can open the history of the 60-foot bus and its route-season context [1] |
| Christkindlmarket | Daley Plaza and nearby winter market hut clusters with market history and the market's public downtown location [28] |
| ZooLights | Lincoln Park Zoo receives festive light strings and shapes. Interactions open the annual ZooLights context [25] |
| Maggie Daley Park Skating Ribbon | The ribbon becomes a lit ice line with skater motion that stops under reduced motion and before WebGL failure [5] |
| Neighborhood ice rinks | Winter outdoor rink props appear in parks and open the park district rink context [14] |
| Chicago Cultural Center interior warmth | Interior light is suggested by glow, not by altering public building art. The card describes the stained-glass domes and free public access [15] |
| Millennium Park winter dressing | Cloud Gate, Crown Fountain area, and the park frame receive snow cover and winter light, not invented closures [17] |
| Chicago winter civic color | The municipal flag, city seal, and city symbolism appear as seasonal vector motifs and open the City's own flag and municipal device pages [8][9] |
| Snow and lake weather props | Lake-effect clouds, drifting snow, and clear blue sky intervals, all as art, not weather claims |

Winter palette targets. Sky is cold cobalt to pale steel. Snow is true white and blue shadow, not uniform gray. Water and ice are pale glass blue. Vegetation is dark evergreen, rust seedhead, and brown bark. Heat and interior light are warm amber and rose. CTA route colors remain recognizable.

## 7. Seasonal style engine

One style source, one local transform. The map should fetch the existing provider style once, then derive four complete visual treatments locally. It should not fetch four separate remote styles.

The transform should map provider layer identities to local seasonal tokens for land, water, parks, buildings, roads, railways, boundaries, symbols, and background. It should preserve route and station colors from the existing CTA content model because those colors carry transit identity.

After construction, season changes should apply in place. Use MapLibre paint properties, sky, light, and authored prop visibility so the map does not reload the whole style and re-request tiles. A seasonal switch should not cause a full map reload and should complete inside the motion budget in section 10.

For sky and fog work, follow the current MapLibre style configuration and light behavior for extruded buildings [30][31][33]. For cache and loading logic, use the current MapLibre Map options and events, including maxTileCacheSize, maxTileCacheZoomLevels, and the Map class methods and events [29][32].

All seasonal layer changes should be testable under plain Node with no browser. A theme fixture should assert that every season has a complete token set and that every mapped provider layer has a token.

## 8. Seamless loading plan

### 8.1 Readiness gate

GeographicMap should not switch the local fallback to the vector canvas on load alone. It should wait for load, then wait for idle and areTilesLoaded before reporting ready. If the camera changes during startup, it should re-read readiness after the next render and after idle.

The readiness state should be represented in the dataset. Add a data-tiles-ready or equivalent attribute so tests can distinguish style readiness from viewport readiness. The task of hiding the SVG should happen only after both are true.

### 8.2 Continuous underlay

Keep the local SVG reference map under the vector canvas. It should share the current season's background, water, and major geography tone so the canvas edge and the SVG edge look identical. This removes the visual difference between loaded and unloaded tiles.

Extend the local fallback beyond the current CTA geometry so it does not have a visible authored edge. Retain the city portal attribution and snapshot date. If the provider style fails, the fallback must remain usable and the retry and 3D controls must keep their current disabled state.

### 8.3 Tile behavior

After readiness, manage the existing vector sources so panning does not expose blank tiles.

Keep parent tiles on screen by tuning source LOD. The Map options support tile cache limits and dynamic cache sizes through maxTileCacheZoomLevels, and Map has source tile LOD parameters [29][32]. The exact numbers must come from measured tile counts on the reference map route, not from a fixed guess.

Set the source maximum zoom carefully because over-zooming large OpenMapTiles sources costs memory and tiles. Use a device tier for pixel ratio and set frame-friendly defaults before style construction.

Use cooperative gestures as today. A modifier still controls wheel zoom, touch panning still needs two fingers, and one-finger touch stays available for the page. Preserve the current page-scroll behavior.

### 8.4 Prewarm design

The MapLibre bundle and style JSON should not begin downloading for the first time only after the map enters the viewport. The map is below the Atlas ride, so the scenic wheel and terminal are the natural prewarm moment. Load the module, fetch and normalize the style JSON, fetch local sprites, and build the style transform while the ride is still active.

Tile requests remain engine-driven. No hidden scraper, queue, or prefetch service should request a large ring of OpenFreeMap tiles outside the map's own viewport. The provider terms forbid automated collection except for offline downloads made at their stated limits, so the plan must stay within normal map rendering behavior unless the self-host decision changes [37].

If the measured acceptance route still exposes detail pop on public tiles, the next step is self-hosted or cached tiles, not a scraper. That is a separate operational decision listed in section 4.

### 8.5 Frame edge and camera limits

Replace the visible model edge with atmosphere.

Set a generous metropolitan camera envelope with several viewport widths of padding. In 3D, add a sky and fog dressing with the seasonal horizon color so distant geometry fades rather than stopping. The outer background should not look like a cut rectangle [30][31].

The local SVG should be oversized behind the map and faded with the same horizon dressing. If the camera is at an allowed extreme, the screen should read as city fading into lake or sky, never as clipped geometry.

## 9. Easter egg system

### 9.1 Content model

Add seasonal easter egg records to the content model. Each record needs a stable id, season, title, teaser, body, sources, coordinate, category, minimum zoom, art reference, interaction state, and accessible label. Use the existing content type system so schema failures block unsafe content.

Every easter egg fact needs a source. Every time-sensitive event needs a window or season note. A food or venue recommendation must follow the existing public-safe and source hedging rules [21][39][40].

The same records should render in the Dispatch as a static field guide so no fact lives only in the world facade. Reuse the existing LandmarksList pattern and content loaders rather than creating a second copy.

### 9.2 Interaction

Map items should be real features in a vector source. Tapping or clicking a marker should select it, reveal a detail card in the existing side sheet or bottom sheet, and keep the selected marker visible with a text label.

Hit radius should be generous enough for touch. The card should include the source links already required by the site and a close control, with Escape closing it.

The field guide should be a keyboard-reachable dialog. It should list all items in the current season plus shared Chicago items. Selecting an item from the list should move the map camera and open the card. The selected item should be focusable again after close.

Each card should have text, not color alone, plus a distinct selected marker state. Reduced motion should stop ambient prop motion and make camera changes immediate.

### 9.3 Discovery progress

If the recommended discovery log is accepted, store only a set of easter egg ids and a count in local storage. No account, no telemetry, and no network call. Provide a clear reset. If you reject this, keep the markers and field guide without tracked progress.

## 10. Performance budgets

Measured budgets should be set after the baseline run, but the acceptance target is that a person cannot observe tile or chunk loading during normal interaction.

| Measure | Target to confirm on reference devices |
|---|---|
| Cold map entry to fallback | Immediate under local static hosting |
| Style and module ready before map entry | Style transform and local layer build ready before first tile request |
| First viewport ready | No blank or provider-colored rectangle at any point |
| Mid-pan visual gaps | No blank or mismatched region for the scripted reference route |
| Seasonal switch | Visible transition completes in 400 ms on reference hardware, or immediately under reduced motion |
| Reference frame time | Desktop p95 frame work under 16.6 ms, mobile under 33 ms, measured from MapLibre render events [32] |
| Memory | Tile cache and map working set stay within the measured budget after the reference pan route |

Budgets that miss the target are scope signals. Reduce source density, tile zoom, prop count, or tier down visuals rather than claiming success while frames drop.

## 11. Testing and verification plan

Static and pure tests

1. Extend the season schema and checks so all four seasons are complete and the Python and TypeScript renderers agree.
2. Add a theme map test for every provider layer that the transform touches and every seasonal token.
3. Add easter egg content validation for coordinates, seasons, source URLs, art paths, duplicate ids, and Dispatch coverage.
4. Keep attribution, public-safe, artwork, and live-data checks active.

Browser tests

1. Repro late readiness with delayed provider style, sprite, and tile fixtures. Assert the local fallback remains visible until idle and tiles are ready.
2. Repro mid-pan gaps with a delayed tile fixture. Assert no blank canvas and no mismatched underlay after camera movement.
3. Repro the visible edge. Drive the camera to the extreme allowed bounds and assert atmospheric dressing and no local fallback crop marker.
4. Exercise seasonal switching in 2D and 3D and assert no WebGL context loss and no style reload spike.
5. Exercise every seasonal easter egg through pointer and keyboard paths at a close zoom.
6. Preserve existing unavailable style, recoverable tile error, and WebGL failure states.

Visual and accessibility review

Use the repo's required nine-viewport geometry matrix after every renderer or layout change. Confirm the five existing Atlas invariants at each size, including the short laptop class. Run the full interaction pass from AGENTS.md.

Review four season frames at desktop, tablet, and phone. Check that text labels remain legible in all four treatments and that no marker relies on color alone. Verify visible focus, semantic buttons, Escape behavior, reduced motion, and the no-JavaScript path.

Do not claim web verification without running it. A successful local build is not a substitute for the interaction pass.

## 12. Delivery sequence

1. Plan and decisions. This document plus answers to the open decisions.
2. Loading baseline and map edge. Readiness gate, continuous underlay, camera envelope, sky and fog, tile cache measurements, and fixture regressions.
3. Seasonal style engine. One fetched style, four local treatments, season switcher, live paint updates, and season checks.
4. Shared interaction and content. Easter egg schema, field guide, marker selection, keyboard and touch paths, Dispatch floor, and content tests.
5. Seasonal packs. Spring, summer, autumn, and winter art, props, copy, interactions, and source records. Each season is a reviewable deliverable.
6. Full visual verification and release. Nine-viewport matrix, interaction pass, live Pages check after merge, and performance review.

Each step should land as a small branch commit or focused pull request, following the repo instruction to track roadmap deliverables as GitHub issues.

## 13. Design direction review before code

Before implementing the four seasonal look changes, build a local design lab with actual current map geometry, content, and authored SVG assets. Review four static season frames plus the current map at desktop and phone. This lets you approve the art direction before source layers, props, and interactions are finalized.

The lab should be scratch only and should not merge into the Dispatch content path until you choose the directions.

## Sources

[1] [CTA Holiday Train and Bus](https://www.transitchicago.com/holidayfleet)
[2] [Chicago Park District floral gardens](https://www.chicagoparkdistrict.com/facilities/floral-gardens)
[3] [Chicago Park District beaches](https://www.chicagoparkdistrict.com/facilities/beaches)
[4] [Jackson Park cherry blossoms](https://www.chicagoparkdistrict.com/cherry-blossoms)
[5] [Maggie Daley Park Skating Ribbon](https://www.chicagoparkdistrict.com/parks-facilities/maggie-daley-skating-ribbon)
[8] [City of Chicago flag page](https://design.chicago.gov/flag)
[9] [City of Chicago municipal device](https://design.chicago.gov/municipal-device)
[10] [Chicago movable bridges](https://www.architecture.org/online-resources/stories-of-chicago/chicagos-movable-bridges)
[11] [Chicago River from industry to recreation](https://www.architecture.org/online-resources/stories-of-chicago/the-chicago-river-from-industry-to-recreation)
[12] [Chicago bungalow](https://www.architecture.org/online-resources/buildings-of-chicago/chicago-bungalow)
[13] [Montrose Beach Dunes Natural Area](https://www.chicagoparkdistrict.com/parks-facilities/lincoln-park-montrose-beach-dunes-natural-area)
[14] [Chicago Park District ice rinks](https://www.chicagoparkdistrict.com/facilities/ice-rinks)
[15] [Chicago Cultural Center](https://chicago.gov/city/en/depts/dca/supp_info/chicago_culturalcenter.html)
[17] [Public art in the Chicago Loop](https://www.choosechicago.com/articles/museums-art/public-art-in-the-chicago-loop)
[20] [Chinatown neighborhood guide](https://www.choosechicago.com/neighborhoods/chinatown)
[21] [Chicago neighborhoods for music lovers](https://www.choosechicago.com/articles/chicago-music/chicago-neighborhoods-for-music-lovers)
[22] [St Patrick's Day in Chicago](https://www.choosechicago.com/articles/holidays/st-patricks-day-chicago)
[23] [Navy Pier summer fireworks](https://navypier.org/pier-events/summer-fireworks)
[24] [Open House Chicago](https://www.architecture.org/events-programs/open-house-chicago)
[25] [Lincoln Park Zoo ZooLights](https://www.lpzoo.org/event/zoolights)
[26] [Chicago festival and event dates](https://chicago.gov/city/en/depts/dca/supp_info/dates.html)
[27] [Chicago Marathon course](https://www.chicagomarathon.com/event-info/participant-information/course)
[28] [Christkindlmarket history and tradition](https://www.christkindlmarket.com/history-tradition)
[29] [MapLibre MapOptions API](https://maplibre.org/maplibre-gl-js/docs/API/type-aliases/MapOptions)
[30] [MapLibre sky style](https://maplibre.org/maplibre-style-spec/sky)
[31] [MapLibre light style](https://maplibre.org/maplibre-style-spec/light)
[32] [MapLibre Map API](https://maplibre.org/maplibre-gl-js/docs/API/classes/Map)
[33] [MapLibre layer style spec](https://maplibre.org/maplibre-style-spec/layers)
[34] [MapLibre life of a tile guide](https://github.com/maplibre/maplibre-gl-js/blob/v6.16.0/developer-guides/life-of-a-tile.md)
[35] [OpenFreeMap](https://openfreemap.org)
[36] [OpenFreeMap quick start](https://openfreemap.org/quick_start)
[37] [OpenFreeMap terms of service](https://openfreemap.org/tos)
[39] [Must-try food in Chicago](https://www.choosechicago.com/articles/food-drink/20-things-to-eat-in-chicago)
[40] [Ultimate Chicago bucket list](https://www.choosechicago.com/articles/bucket-list/the-ultimate-chicago-bucket-list)
[41] [Pilsen neighborhood brochure](https://cdn.choosechicago.com/uploads/2023/06/2022_CC_Neighborhood_Pilsen_Brochure_11x8_v4_PRINT.pdf)
[42] [Chicago neighborhood excursions](https://www.choosechicago.com/travel-trade/chicago-group-itineraries/3-half-day-chicago-group-neighborhood-excursions)
[43] [Bronzeville neighborhood guide](https://www.choosechicago.com/neighborhoods/bronzeville)
[44] [Humboldt Park neighborhood guide](https://www.choosechicago.com/neighborhoods/humboldt-park)
[45] [Uptown neighborhood guide](https://www.choosechicago.com/neighborhoods/uptown)
[46] [Hyde Park neighborhood guide](https://www.choosechicago.com/neighborhoods/hyde-park)
