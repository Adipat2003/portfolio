
#!/usr/bin/env python3
"""Build src/content/atlas-highlights.ts, the shared place records for the Atlas
marks and the Dispatch place list.

Geometry comes from records the repository already ships plus two bounded City
pulls that stay outside the repository:

  content/chicago-basemap.json                    trail and park boundaries
  content/atlas-building-highlights.ts            building outlines
  landmarks extract (Individual Landmarks)        bridge and esplanade boundary
  storefronts extract (City street centrelines)   awning and storefront headings

Editorial copy comes from the operator pages fetched while matching, recorded in
OPERATORS below, and from the seasonal discovery records ported from PR #143.
Nothing in the copy upgrades a list, a preview or a self-reported number.

Usage:
  python3 scripts/build-atlas-highlights.py \
    --basemap content/chicago-basemap.json --landmarks landmarks.json \
    --storefronts storefronts.json --discoveries src/content/atlas-discoveries.ts \
    --out src/content/atlas-highlights.ts
"""

import argparse
import json
import math
import re
from pathlib import Path

ORIGIN_LAT, ORIGIN_LON = 41.8848, -87.6325
RAD = math.pi / 180
E2 = 0.00669437999014
EAST = 6378137 * math.cos(ORIGIN_LAT * RAD) / math.sqrt(1 - E2 * math.sin(ORIGIN_LAT * RAD) ** 2)
NORTH = 6378137 * (1 - E2) / (1 - E2 * math.sin(ORIGIN_LAT * RAD) ** 2) ** 1.5

CENSUS = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress"
BELI_RESY = "https://www.beli.com"
OPENTABLE = "https://www.opentable.com"

# The mark sits at the Census Geocoder's approximate street-address position, so
# every access line says so in visitor-facing language and no card implies a
# verified entrance.
DISCLOSURE = "The map mark sits at the approximate address position from the US Census Geocoder, not a verified entrance."

# Operator facts, each captured from the operator's own page while matching.
OPERATORS = {
    "bavettes": dict(
        lead="French flair, steakhouse staples and classic cocktails on Kinzie Street.",
        detail="The operator describes a stylish departure from a traditional steakhouse: French flair and fine dining without the formality, with steakhouse staples, classic cocktails and curated wines.",
        access="218 W Kinzie St, Chicago, IL 60654. Monday to Thursday 4pm to 10:30pm, Friday and Saturday 3pm to 11pm, Sunday 3pm to 10:30pm, with holiday hours published. Valet at 230 W Kinzie Street. 312-624-8154. Reservations open 21 days ahead at 9am.",
        sources=["https://www.bavettessteakhouse.com/chicago/home", "https://www.bavettessteakhouse.com/chicago/about"],
    ),
    "indienne": dict(
        lead="Progressive Indian fine dining on Huron Street in River North.",
        detail="The restaurant describes its approach as progressive Indian fine dining. Its pastry team also makes celebration cakes on request, with 48 hours' notice.",
        access="217 West Huron Street, Chicago, Illinois 60654. 312-291-9427.",
        sources=["https://www.indiennechicago.com/", "https://www.indiennechicago.com/information"],
    ),
    "armitage-alehouse": dict(
        lead="Pub fare and dishes rooted in India meet ales and cocktails in Lincoln Park.",
        detail="The operator describes select ales and cocktails alongside hearty pub fare and dishes rooted in India. Its wine list focuses on French and American bottles, including curry-friendly selections.",
        access="1000 W Armitage Ave, Chicago, IL. 773-270-6402. Reservations open 21 days ahead at 9am.",
        sources=["https://www.armitagealehouse.com/about"],
    ),
    "monteverde": dict(
        lead="A West Loop pastificio where handmade pasta is made behind the bar.",
        detail="The operator describes a custom-built pastificio behind the bar where fresh pasta is made throughout the day. Its traditional balsamic vinegar ages in a series of wood barrels.",
        access="1020 West Madison Street, Chicago IL 60607. 312-888-3041, with reservations handled through the operator's reservations page.",
        sources=["https://monteverdechicago.com/about/"],
    ),
    "maxwells-trading": dict(
        lead="A West Loop dining room above an urban farm.",
        detail="The operator says partners Josh Tilden and Erling Wu-Bower opened Maxwells as their place to unwind, eat, drink and listen to music. Its menu blends Asian influences with deeply American traditions, using ingredients grown by The Roof Crop above the dining room.",
        access="1516 W Carroll Ave, Chicago, IL 60607. 312-896-4410. Tuesday to Thursday 4:30pm to 9pm, with later hours published for the rest of the week.",
        sources=["https://www.maxwellstrading.com/about"],
    ),
    "walnut-room": dict(
        lead="The Marshall Field's Walnut Room, the dining room inside Macy's on State Street.",
        detail="The operator describes rare Circassian walnut paneling, dazzling Austrian crystal chandeliers, and an expansive 17,000-square-foot dining room, and frames the room as a timeless blend of elegance and comfort. The Christmas holidays are the period the operator singles out.",
        access="111 North State Street, Chicago, Illinois 60602. 312-781-5219.",
        sources=["https://macysrestaurants.com/walnut-room/"],
    ),
    "pizzeria-portofino": dict(
        lead="Riverfront Italian dining on the Chicago Riverwalk at Clark Street.",
        detail="The menu features hand-stretched pizzas, vegetable antipasti, charcoal-grilled seafood, coastal wines and spritzes. The restaurant also describes riverfront dining with patio seating and daily guest boat docking.",
        access="317 N Clark St, Chicago, IL. One block north of the Clark/Lake stop on the Blue Line. Cash-free. Valet on James Tyree Way. Boat docking offered.",
        sources=["https://www.pizzeriaportofino.com/"],
    ),
    "naia": dict(
        lead="A River North menu that runs from mezze and raw bar to skewers and cocktails.",
        detail="The operator's menu spans spreads, mezze, raw bar, skewers and house cocktails. Its location page links to boat docking on the nearby riverfront and the restaurant publishes reservations up to 14 days ahead.",
        access="300 N Lasalle, Chicago, IL 60654. Reservations open 14 days ahead at midnight. Boat docking offered.",
        sources=["https://www.naiarestaurant.com/food-drink/", "https://www.naiarestaurant.com/location/naia/"],
    ),
    "gibsons-italia": dict(
        lead="A modern Italian steakhouse on Canal Street.",
        detail="The operator's menu pairs Italian dishes with American steakhouse classics, including seafood, risotto, vegetables and gold-extruded pasta alongside its beef selection.",
        access="233 N Canal St, Chicago, IL 60654.",
        sources=["https://gibsonsitalia.com/"],
    ),
    "roberts-pizza": dict(
        lead="Brick-oven, thin-crust pizza beside the Ogden Slip.",
        detail="The operator says its brick-oven dough reflects a twenty-year effort. The patio looks over the river, and entrances are on Illinois and McClurg.",
        access="465 N McClurg Ct, Chicago IL, along the Ogden Slip. Entrances on Illinois and McClurg. 312-265-1328.",
        sources=["https://robertspizza.com/"],
    ),
}

COLLECTION_LABEL = {
    "beli-resy": "listed on the public Beli x Resy top-rated list, published October 30, 2026",
    "weekly": "listed on the public OpenTable weekly most-booked list, checked October 30, 2026",
}



def to_river(lon, lat):
    return [(lon - ORIGIN_LON) * RAD * EAST, (ORIGIN_LAT - lat) * RAD * NORTH]


def ring_area(ring):
    total = 0.0
    for k in range(len(ring) - 1):
        total += ring[k][0] * ring[k + 1][1] - ring[k + 1][0] * ring[k][1]
    return total / 2


def rdp(points, tolerance):
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        lo, hi = stack.pop()
        ax, az = points[lo]; bx, bz = points[hi]
        dx, dz = bx - ax, bz - az
        seg = math.hypot(dx, dz)
        worst, wi = -1.0, None
        for k in range(lo + 1, hi):
            px, pz = points[k]
            d = math.hypot(px - ax, pz - az) if seg == 0 else abs(dz * (px - ax) - dx * (pz - az)) / seg
            if d > worst:
                worst, wi = d, k
        if wi is not None and worst > tolerance:
            keep[wi] = True
            stack.append((lo, wi)); stack.append((wi, hi))
    return [p for p, k in zip(points, keep) if k]


def simplify_ring(points, tolerance, cap):
    closed = points + [points[0]]
    out = rdp(closed, tolerance)
    if out and out[0] == out[-1]:
        out = out[:-1]
    while len(out) > cap and tolerance < 64:
        tolerance *= 2
        out = rdp(closed, tolerance)
        if out and out[0] == out[-1]:
            out = out[:-1]
    if ring_area(out + [out[0]]) < 0:
        out = [out[0], *reversed(out[1:])]
    return [[round(v, 1) for v in p] for p in out]


def parse_path(path):
    subs = []
    for chunk in path.replace("Z", "").split("M")[1:]:
        pts = []
        for pair in chunk.split("L"):
            if "," in pair:
                a, b = pair.split(",")
                pts.append([float(a), float(b)])
        if len(pts) >= 2:
            subs.append(pts)
    return subs


def cta_pt_to_river(point, projection):
    factor = projection["radius"] / projection["metresPerUnit"]
    origin_lat, origin_lon = projection["origin"]
    lon = origin_lon + point[0] / (factor * RAD * math.cos(RAD * origin_lat))
    lat = origin_lat - point[1] / (factor * RAD)
    return to_river(lon, lat)


def num(value):
    text = "%.1f" % value
    return text if text != "-0.0" else "0.0"


def num_zoom(value):
    text = ("%.2f" % value).rstrip("0").rstrip(".")
    return text if text else "0"


def point_literal(point):
    return "[" + num(point[0]) + ", " + num(point[1]) + "]"


def ring_literal(points, indent):
    pad = " " * indent
    inner = ",\n".join(pad + "  " + point_literal(p) for p in points)
    return "[\n" + inner + ",\n" + pad + "]"


def parse_discoveries(path):
    text = Path(path).read_text()
    records = []
    for block in text.split("  {")[1:]:
        def field(name):
            m = re.search(name + r': "((?:[^"\\]|\\.)*)"', block)
            return m.group(1) if m else ""
        mz = re.search(r"minimumZoom: ([\d.]+)", block)
        coord = re.search(r"coordinate: here\(([-\d.]+), ([-\d.]+)\)", block)
        sources = re.findall(r'source\("([^"]+)", "([^"]+)"\)', block)
        records.append(dict(
            id=field("id"), season=field("season"), category=field("category"),
            title=field("title"), teaser=field("teaser"), body=field("body"),
            neighborhood=field("neighborhood"), accessibleLabel=field("accessibleLabel"),
            minimumZoom=float(mz.group(1)) if mz else 0.05,
            coordinate=(float(coord.group(1)), float(coord.group(2))) if coord else None,
            sources=[{"title": t, "url": u} for t, u in sources],
        ))
    return records



# The seasonal and public-space marks whose shapes ship, each keyed by the
# discovery record it carries, plus the shape source.
SEASONAL_MARKS = {
    "spring-desusable-bridge": ("bridge-deck", "landmark", "L-219"),
    "spring-jackson-park-blossoms": ("park-ring", "basemap", "JACKSON (ANDREW)"),
    "spring-the-606": ("trail-ring", "basemap", "BLOOMINGDALE TRAIL"),
}

SEASONAL_CADENCE = {
    "spring-desusable-bridge": "preview scene",
    "spring-jackson-park-blossoms": "recurring event",
    "spring-the-606": "standing scene",
}

PUBLIC_SPACES = [
    dict(id="wacker-esplanade", name="Wacker Drive Esplanade",
         neighborhood="The Loop", landmark="L-219"),
]


def largest_ring(subpaths_river):
    return max(subpaths_river, key=lambda ring: abs(ring_area(ring)))


def basemap_ring(basemap, name):
    projection = basemap["metadata"]["projection"]
    for park in basemap["parks"]:
        if park["name"] == name:
            subs = parse_path(park["path"])
            rings = []
            for sub in subs:
                rings.append([p for pt in sub for p in [cta_pt_to_river(pt, projection)]])
            return largest_ring(rings)
    raise SystemExit("basemap has no park named " + name)


def bridge_deck(landmarks):
    """The Michigan Avenue Bridge deck, read off the landmark polygon's extent
    where it crosses the main branch of the river."""
    for record in landmarks:
        if record["name"] != "Michigan Avenue Bridge and Wacker Dr Esplanade":
            continue
        ring = [to_river(*p) for poly in record["the_geom"]["coordinates"] for p in poly[0]]
        # The deck is the short east-west span where the landmark polygon meets
        # the river's north-south bank, at the Michigan Avenue crossing.
        west = max((p for p in ring if p[1] > -420 and p[1] < -410 and p[0] < 660), key=lambda p: p[0])
        east = max((p for p in ring if p[1] > -420 and p[1] < -410 and p[0] > 700), key=lambda p: p[0])
        return [west, east]
    raise SystemExit("landmarks extract has no Michigan Avenue Bridge record")


def esplanade_ring(landmarks):
    for record in landmarks:
        if record["name"] != "Michigan Avenue Bridge and Wacker Dr Esplanade":
            continue
        return [to_river(*p) for poly in record["the_geom"]["coordinates"] for p in poly[0]]
    raise SystemExit("landmarks extract has no esplanade record")


def emit(out_path, args, places, discoveries, storefronts, basemap, landmarks):
    restaurant_entries = []
    for place in places:
        operator = OPERATORS[place["id"]]
        storefront = storefronts[place["id"]]
        anchor = to_river(place["lon"], place["lat"])
        heading = storefront["bearing"]
        sources = list(operator["sources"])
        sources.append("%s?address=%s&benchmark=Public_AR_Current&format=json" % (CENSUS, urllib_quote(place["address"])))
        collection_url = "https://www.opentable.com" if place["collection"] == "weekly" else BELI_RESY
        sources.append(collection_url)
        restaurant_entries.append(dict(
            id="restaurant-" + place["id"],
            category="restaurant",
            name=place["name"],
            neighborhood=place["neighborhood"],
            lead=operator["lead"],
            listing="%s at rank %d" % (COLLECTION_LABEL[place["collection"]], place["rank"]),
            detail=operator["detail"],
            access=operator["access"] + " " + DISCLOSURE,
            cadence="standing scene",
            notice=place.get("notice"),
            sources=sources,
            anchor=anchor,
            mark=dict(kind="awning", center=anchor, heading=heading, width=7),
            selectedMark=dict(kind="storefront", center=anchor, heading=heading, width=16),
            minimumZoom=0.05,
        ))

    seasonal_entries = []
    for record in discoveries:
        if record["id"] not in SEASONAL_MARKS:
            continue
        kind, layer, name = SEASONAL_MARKS[record["id"]]
        anchor = to_river(record["coordinate"][1], record["coordinate"][0]) if record["coordinate"] else None
        if kind == "bridge-deck":
            deck = bridge_deck(landmarks)
            mark = dict(kind="segment", start=deck[0], end=deck[1])
            anchor = anchor or [(deck[0][0] + deck[1][0]) / 2, (deck[0][1] + deck[1][1]) / 2]
        elif kind == "park-ring":
            ring = simplify_ring(basemap_ring(basemap, name), 18, 24)
            mark = dict(kind="ring", ring=ring)
            anchor = anchor or ring_centroid(ring)
        else:
            ring = simplify_ring(basemap_ring(basemap, name), 18, 24)
            mark = dict(kind="ring", ring=ring)
            anchor = anchor or ring_centroid(ring)
        seasonal_entries.append(dict(
            id="seasonal-" + record["id"],
            category="seasonal",
            name=record["title"],
            neighborhood=record["neighborhood"],
            lead=record["teaser"],
            detail=record["body"],
            cadence=SEASONAL_CADENCE[record["id"]],
            sources=[source["url"] for source in record["sources"]],
            anchor=anchor,
            mark=mark,
            selectedMark=mark,
            minimumZoom=record["minimumZoom"],
        ))

    public_entries = []
    for space in PUBLIC_SPACES:
        ring = simplify_ring(esplanade_ring(landmarks), 2, 24)
        centroid = ring_centroid(ring)
        public_entries.append(dict(
            id="public-space-" + space["id"],
            category="public-space",
            name=space["name"],
            neighborhood=space["neighborhood"],
            lead="The public esplanade on the river's south bank between Michigan and Wabash.",
            detail="The City's Individual Landmarks record covers this esplanade together with the Michigan Avenue Bridge, at the south side of the Chicago River between Michigan and Wabash, with the landmark designation dates 1920 and 1926. The mark traces the recorded boundary, so the public space reads as a place on the bank rather than a label on the water.",
            cadence="standing scene",
            sources=["https://data.cityofchicago.org/d/uct4-hrvh"],
            anchor=centroid,
            mark=dict(kind="ring", ring=ring),
            selectedMark=dict(kind="ring", ring=ring),
            minimumZoom=0.05,
        ))

    write_module(out_path, restaurant_entries, seasonal_entries, public_entries)
    print("restaurants: %d, seasonal: %d, public spaces: %d" % (len(restaurant_entries), len(seasonal_entries), len(public_entries)))


def ring_centroid(ring):
    closed = ring + [ring[0]]
    area = ring_area(closed)
    if not area:
        return [sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)]
    cx = cz = 0.0
    for k in range(len(closed) - 1):
        cross = closed[k][0] * closed[k + 1][1] - closed[k + 1][0] * closed[k][1]
        cx += (closed[k][0] + closed[k + 1][0]) * cross
        cz += (closed[k][1] + closed[k + 1][1]) * cross
    return [round(cx / (6 * area), 1), round(cz / (6 * area), 1)]


def urllib_quote(text):
    return re.sub(r"[^A-Za-z0-9]", lambda m: "%%%02X" % ord(m.group(0)), text.replace(" ", "+"))



HEADER = """import { ATLAS_BUILDING_HIGHLIGHTS, type AtlasBuildingMotion } from "./atlas-building-highlights";
import { atlas } from "./load";

/**
 * Shared place records for the Atlas marks and the Dispatch place list, so the
 * world view and the reading view carry the same facts from one file.
 *
 * Restaurants are the ten public-list records in content/public-places.json,
 * with addresses and room facts taken from each operator's own page and the
 * mark anchored at the US Census Geocoder's approximate street-address
 * location, which is not an entrance. Every restaurant record's access line
 * repeats that in its own words, so a card read on its own, in either facade,
 * never implies a verified entrance. Public list positions are quoted as
 * lists, never as recommendations, and the private Bite Radar visits stay out
 * of this file entirely.
 *
 * Seasonal records come from the discovery records ported from PR #143. Only
 * the records whose shape could be verified carry a scene mark: the Bloomingdale
 * Trail corridor from the City parks layer, the Michigan Avenue Bridge deck and
 * the Wacker Drive Esplanade boundary from the Individual Landmarks record, and
 * Jackson Park's boundary from the City parks layer. Cadence separates a
 * standing scene, a recurring event and a preview scene so a preview never
 * reads as a confirmed date.
 *
 * Architecture marks read the building registry, so one record drives the
 * outline in the world view, the CTA stop bindings, the list and the Dispatch.
 * Each record carries its registry reveal treatment and verified setbacks.
 * Willis walks its setback rings up the tower, Marina City and the Wrigley
 * group reveal in their sourced order, and Aqua sweeps its perimeter. The
 * other matched buildings use restrained sequences of their fixed City
 * footprint outline. Those map cues describe the footprint, not a facade.
 * Reduced motion paints the final state with no reveal.
 *
 * Local metres are the river scene frame of src/lib/atlas-river-cta.ts: x east,
 * z south, one unit one metre, origin 41.8848 N, 87.6325 W. Headings are
 * degrees clockwise from north along the City street centreline at the record.
 */
"""

TYPES = """
export type HighlightCategory = "restaurant" | "seasonal" | "public-space" | "architecture";

/** A point in the downtown river scene's local metres: x east, z south. */
export type LocalMetres = readonly [x: number, z: number];

/** The mark drawn for a highlight, in the scene's local metres. */
export type HighlightMark =
  | { kind: "awning"; center: LocalMetres; heading: number; width: number }
  | { kind: "storefront"; center: LocalMetres; heading: number; width: number }
  | { kind: "ring"; ring: readonly LocalMetres[] }
  | { kind: "segment"; start: LocalMetres; end: LocalMetres };

/**
 * How a mark draws when it arrives or is selected, carried over from the
 * building registry's sourced feature motion or fixed outline treatment.
 */
export type HighlightMotion = AtlasBuildingMotion;

/** A setback ring with the height each one is drawn at. */
export type HighlightSetback = { height: number; ring: readonly LocalMetres[] };

/**
 * How the record stands in time. A standing scene holds year round, a recurring
 * event returns on its own schedule, and a preview scene is what the world view
 * draws rather than a confirmed condition.
 */
export type HighlightCadence = "standing scene" | "recurring event" | "preview scene";

export type AtlasHighlight = {
  /** Stable slug, the selection key from the list, the map and Dispatch. */
  id: string;
  category: HighlightCategory;
  name: string;
  neighborhood: string;
  /** One line lead. */
  lead: string;
  /** What the place offers and what to look for. */
  detail: string;
  /** Public list position, quoted as a list and never as a recommendation. */
  listing?: string;
  /** Verified visit and access context. */
  access?: string;
  /** A notice the record carries, kept verbatim in meaning. */
  notice?: string;
  cadence: HighlightCadence;
  sources: readonly string[];
  /** Stable anchor at city scale, where selection and the camera aim. */
  anchor: LocalMetres;
  /** The mark drawn at city scale. */
  mark: HighlightMark;
  /** The mark drawn when the record is selected. */
  selectedMark?: HighlightMark;
  /** Registry motion preset, architecture records only. */
  motion?: HighlightMotion;
  /** City group the record belongs to, e.g. "marina-city". */
  group?: string;
  /** Setback rings with the height each one is drawn at, Willis Tower only. */
  setbacks?: readonly HighlightSetback[];
  /** City-scale zoom where the mark first draws. */
  minimumZoom: number;
};
"""

ARCH = """
/**
 * Architecture marks consume the building registry: the outline is the matched
 * City footprint, the anchor is the registry ground anchor, and the motion
 * preset stays with the building record.
 */
export const architectureHighlights: readonly AtlasHighlight[] = ATLAS_BUILDING_HIGHLIGHTS.map((building) => ({
  id: "building-" + building.id,
  category: "architecture",
  name: building.name,
  neighborhood: "Chicago",
  lead: building.id === "willis-tower"
    ? "Sourced tower setbacks at " + building.city?.address + "."
    : "Approximate map location near " + building.city?.address + ".",
  detail: "group" in building && building.group === "marina-city"
    ? `The ${building.name.endsWith("(east)") ? "east" : "west"} tower in Marina City's corncob pair, wrapped in petal-shaped balcony bands.`
    : ("feature" in building ? building.feature : undefined) ?? atlas.buildings.find((entry) => entry.name === building.name)?.feature
    ?? "The authored silhouette stands on the matched City footprint.",
  cadence: "standing scene",
  sources: building.sources,
  anchor: [building.anchors!.ground[0], building.anchors!.ground[2]],
  mark: { kind: "ring", ring: building.outline },
  selectedMark: { kind: "ring", ring: building.outline },
  motion: building.motion,
  // The registry array is inferred per entry, so an optional field is read
  // through a presence check rather than a cast.
  group: "group" in building ? building.group : undefined,
  setbacks: "setbacks" in building ? building.setbacks : undefined,
  minimumZoom: 0.05,
}));

export const atlasHighlightsById = new Map(
  [...atlasHighlights, ...architectureHighlights].map((highlight) => [highlight.id, highlight]),
);

/** Every highlight record, one array for the list, the filters and Dispatch. */
export const allHighlights: readonly AtlasHighlight[] = [...atlasHighlights, ...architectureHighlights];
"""


def entry_literal(entry):
    lines = ["  {"]
    lines.append('    id: "%s",' % entry["id"])
    lines.append('    category: "%s",' % entry["category"])
    lines.append('    name: "%s",' % entry["name"])
    lines.append('    neighborhood: "%s",' % entry["neighborhood"])
    lines.append('    lead: "%s",' % entry["lead"].replace('"', '\\"'))
    if entry.get("listing"):
        lines.append('    listing: "%s",' % entry["listing"].replace('"', '\\"'))
    lines.append('    detail: "%s",' % entry["detail"].replace('"', '\\"'))
    if entry.get("access"):
        lines.append('    access: "%s",' % entry["access"].replace('"', '\\"'))
    if entry.get("notice"):
        lines.append('    notice: "%s",' % entry["notice"].replace('"', '\\"'))
    lines.append('    cadence: "%s",' % entry["cadence"])
    lines.append("    sources: [%s]," % ", ".join('"%s"' % url for url in entry["sources"]))
    lines.append("    anchor: %s," % point_literal(entry["anchor"]))
    lines.append("    mark: %s," % mark_literal(entry["mark"], 4))
    if entry.get("selectedMark"):
        lines.append("    selectedMark: %s," % mark_literal(entry["selectedMark"], 4))
    lines.append("    minimumZoom: %s," % num_zoom(entry["minimumZoom"]))
    lines.append("  },")
    return "\n".join(lines)


def mark_literal(mark, indent):
    pad = " " * indent
    if mark["kind"] in ("awning", "storefront"):
        inner = "center: %s, heading: %s, width: %s" % (
            point_literal(mark["center"]), num(math.degrees(mark["heading"])), num(mark["width"]))
        return "{ kind: \"%s\", %s }" % (mark["kind"], inner)
    if mark["kind"] == "segment":
        return '{ kind: "segment", start: %s, end: %s }' % (point_literal(mark["start"]), point_literal(mark["end"]))
    body = ring_literal(mark["ring"], indent + 2)
    return '{ kind: "ring", ring: %s }' % body


def write_module(path, restaurants, seasons, spaces):
    out = [HEADER, TYPES, ""]
    out.append("/** Records whose shapes ship as Atlas marks: restaurants, seasons, public spaces. */")
    out.append("export const atlasHighlights: readonly AtlasHighlight[] = [")
    for entry in restaurants + seasons + spaces:
        out.append(entry_literal(entry))
    out.append("];")
    out.append(ARCH)
    Path(path).write_text("\n".join(out) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--basemap", required=True)
    parser.add_argument("--landmarks", required=True)
    parser.add_argument("--storefronts", required=True)
    parser.add_argument("--discoveries", required=True)
    parser.add_argument("--places", default="content/public-places.json")
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    places = json.loads(Path(args.places).read_text())["places"]
    discoveries = parse_discoveries(args.discoveries)
    storefronts = json.loads(Path(args.storefronts).read_text())
    basemap = json.loads(Path(args.basemap).read_text())
    landmarks = json.loads(Path(args.landmarks).read_text())
    emit(args.out, args, places, discoveries, storefronts, basemap, landmarks)


if __name__ == "__main__":
    main()
