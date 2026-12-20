import { ATLAS_BUILDING_HIGHLIGHTS, type AtlasBuildingMotion } from "./atlas-building-highlights";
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


/** Records whose shapes ship as Atlas marks: restaurants, seasons, public spaces. */
export const atlasHighlights: readonly AtlasHighlight[] = [
  {
    id: "restaurant-bavettes",
    category: "restaurant",
    name: "Bavette’s Bar & Boeuf",
    neighborhood: "River North",
    lead: "French flair, steakhouse staples and classic cocktails on Kinzie Street.",
    listing: "listed on the public Beli x Resy top-rated list, published October 30, 2026 at rank 1",
    detail: "The operator describes a stylish departure from a traditional steakhouse: French flair and fine dining without the formality, with steakhouse staples, classic cocktails and curated wines.",
    access: "218 W Kinzie St, Chicago, IL 60654. Monday to Thursday 4pm to 10:30pm, Friday and Saturday 3pm to 11pm, Sunday 3pm to 10:30pm, with holiday hours published. Valet at 230 W Kinzie Street. 312-624-8154. Reservations open 21 days ahead at 9am. The map mark sits at the approximate address position from the US Census Geocoder, not a verified entrance.",
    notice: "The operator's Chicago page carries a Welcome Back notice and reports reservations are now available.",
    cadence: "standing scene",
    sources: ["https://www.bavettessteakhouse.com/chicago/home", "https://www.bavettessteakhouse.com/chicago/about", "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=218%2BW%2BKinzie%2BSt%2C%2BChicago%2C%2BIL&benchmark=Public_AR_Current&format=json", "https://www.beli.com"],
    anchor: [-158.8, -490.7],
    mark: { kind: "awning", center: [-158.8, -490.7], heading: -90.8, width: 7.0 },
    selectedMark: { kind: "storefront", center: [-158.8, -490.7], heading: -90.8, width: 16.0 },
    minimumZoom: 0.05,
  },
  {
    id: "restaurant-indienne",
    category: "restaurant",
    name: "Indienne",
    neighborhood: "River North",
    lead: "Progressive Indian fine dining on Huron Street in River North.",
    listing: "listed on the public Beli x Resy top-rated list, published October 30, 2026 at rank 2",
    detail: "The restaurant describes its approach as progressive Indian fine dining. Its pastry team also makes celebration cakes on request, with 48 hours' notice.",
    access: "217 West Huron Street, Chicago, Illinois 60654. 312-291-9427. The map mark sits at the approximate address position from the US Census Geocoder, not a verified entrance.",
    cadence: "standing scene",
    sources: ["https://www.indiennechicago.com/", "https://www.indiennechicago.com/information", "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=217%2BW%2BHuron%2BSt%2C%2BChicago%2C%2BIL&benchmark=Public_AR_Current&format=json", "https://www.beli.com"],
    anchor: [-201.8, -1102.2],
    mark: { kind: "awning", center: [-201.8, -1102.2], heading: -91.0, width: 7.0 },
    selectedMark: { kind: "storefront", center: [-201.8, -1102.2], heading: -91.0, width: 16.0 },
    minimumZoom: 0.05,
  },
  {
    id: "restaurant-armitage-alehouse",
    category: "restaurant",
    name: "Armitage Alehouse",
    neighborhood: "Lincoln Park",
    lead: "Pub fare and dishes rooted in India meet ales and cocktails in Lincoln Park.",
    listing: "listed on the public Beli x Resy top-rated list, published October 30, 2026 at rank 3",
    detail: "The operator describes select ales and cocktails alongside hearty pub fare and dishes rooted in India. Its wine list focuses on French and American bottles, including curry-friendly selections.",
    access: "1000 W Armitage Ave, Chicago, IL. 773-270-6402. Reservations open 21 days ahead at 9am. The map mark sits at the approximate address position from the US Census Geocoder, not a verified entrance.",
    cadence: "standing scene",
    sources: ["https://www.armitagealehouse.com/about", "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=1000%2BW%2BArmitage%2BAve%2C%2BChicago%2C%2BIL&benchmark=Public_AR_Current&format=json", "https://www.beli.com"],
    anchor: [-1738.5, -3705.4],
    mark: { kind: "awning", center: [-1738.5, -3705.4], heading: -91.2, width: 7.0 },
    selectedMark: { kind: "storefront", center: [-1738.5, -3705.4], heading: -91.2, width: 16.0 },
    minimumZoom: 0.05,
  },
  {
    id: "restaurant-monteverde",
    category: "restaurant",
    name: "Monteverde",
    neighborhood: "West Loop",
    lead: "A West Loop pastificio where handmade pasta is made behind the bar.",
    listing: "listed on the public Beli x Resy top-rated list, published October 30, 2026 at rank 4",
    detail: "The operator describes a custom-built pastificio behind the bar where fresh pasta is made throughout the day. Its traditional balsamic vinegar ages in a series of wood barrels.",
    access: "1020 West Madison Street, Chicago IL 60607. 312-888-3041, with reservations handled through the operator's reservations page. The map mark sits at the approximate address position from the US Census Geocoder, not a verified entrance.",
    cadence: "standing scene",
    sources: ["https://monteverdechicago.com/about/", "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=1020%2BW%2BMadison%2BSt%2C%2BChicago%2C%2BIL&benchmark=Public_AR_Current&format=json", "https://www.beli.com"],
    anchor: [-1710.8, 338.1],
    mark: { kind: "awning", center: [-1710.8, 338.1], heading: -91.3, width: 7.0 },
    selectedMark: { kind: "storefront", center: [-1710.8, 338.1], heading: -91.3, width: 16.0 },
    minimumZoom: 0.05,
  },
  {
    id: "restaurant-maxwells-trading",
    category: "restaurant",
    name: "Maxwells Trading",
    neighborhood: "West Loop",
    lead: "A West Loop dining room above an urban farm.",
    listing: "listed on the public Beli x Resy top-rated list, published October 30, 2026 at rank 5",
    detail: "The operator says partners Josh Tilden and Erling Wu-Bower opened Maxwells as their place to unwind, eat, drink and listen to music. Its menu blends Asian influences with deeply American traditions, using ingredients grown by The Roof Crop above the dining room.",
    access: "1516 W Carroll Ave, Chicago, IL 60607. 312-896-4410. Tuesday to Thursday 4:30pm to 9pm, with later hours published for the rest of the week. The map mark sits at the approximate address position from the US Census Geocoder, not a verified entrance.",
    cadence: "standing scene",
    sources: ["https://www.maxwellstrading.com/about", "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=1516%2BW%2BCarroll%2BAve%2C%2BChicago%2C%2BIL&benchmark=Public_AR_Current&format=json", "https://www.beli.com"],
    anchor: [-2713.1, -296.4],
    mark: { kind: "awning", center: [-2713.1, -296.4], heading: -91.1, width: 7.0 },
    selectedMark: { kind: "storefront", center: [-2713.1, -296.4], heading: -91.1, width: 16.0 },
    minimumZoom: 0.05,
  },
  {
    id: "restaurant-walnut-room",
    category: "restaurant",
    name: "The Walnut Room",
    neighborhood: "Loop",
    lead: "The Marshall Field's Walnut Room, the dining room inside Macy's on State Street.",
    listing: "listed on the public OpenTable weekly most-booked list, checked October 30, 2026 at rank 1",
    detail: "The operator describes rare Circassian walnut paneling, dazzling Austrian crystal chandeliers, and an expansive 17,000-square-foot dining room, and frames the room as a timeless blend of elegance and comfort. The Christmas holidays are the period the operator singles out.",
    access: "111 North State Street, Chicago, Illinois 60602. 312-781-5219. The map mark sits at the approximate address position from the US Census Geocoder, not a verified entrance.",
    cadence: "standing scene",
    sources: ["https://macysrestaurants.com/walnut-room/", "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=111%2BN%2BState%2BSt%2C%2BChicago%2C%2BIL&benchmark=Public_AR_Current&format=json", "https://www.opentable.com"],
    anchor: [389.4, 123.3],
    mark: { kind: "awning", center: [389.4, 123.3], heading: -1.7, width: 7.0 },
    selectedMark: { kind: "storefront", center: [389.4, 123.3], heading: -1.7, width: 16.0 },
    minimumZoom: 0.05,
  },
  {
    id: "restaurant-pizzeria-portofino",
    category: "restaurant",
    name: "Pizzeria Portofino",
    neighborhood: "River North",
    lead: "Riverfront Italian dining on the Chicago Riverwalk at Clark Street.",
    listing: "listed on the public OpenTable weekly most-booked list, checked October 30, 2026 at rank 2",
    detail: "The menu features hand-stretched pizzas, vegetable antipasti, charcoal-grilled seafood, coastal wines and spritzes. The restaurant also describes riverfront dining with patio seating and daily guest boat docking.",
    access: "317 N Clark St, Chicago, IL. One block north of the Clark/Lake stop on the Blue Line. Cash-free. Valet on James Tyree Way. Boat docking offered. The map mark sits at the approximate address position from the US Census Geocoder, not a verified entrance.",
    cadence: "standing scene",
    sources: ["https://www.pizzeriaportofino.com/", "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=317%2BN%2BClark%2BSt%2C%2BChicago%2C%2BIL&benchmark=Public_AR_Current&format=json", "https://www.opentable.com"],
    anchor: [128.0, -363.2],
    mark: { kind: "awning", center: [128.0, -363.2], heading: -0.6, width: 7.0 },
    selectedMark: { kind: "storefront", center: [128.0, -363.2], heading: -0.6, width: 16.0 },
    minimumZoom: 0.05,
  },
  {
    id: "restaurant-naia",
    category: "restaurant",
    name: "NAIA",
    neighborhood: "River North",
    lead: "A River North menu that runs from mezze and raw bar to skewers and cocktails.",
    listing: "listed on the public OpenTable weekly most-booked list, checked October 30, 2026 at rank 3",
    detail: "The operator's menu spans spreads, mezze, raw bar, skewers and house cocktails. Its location page links to boat docking on the nearby riverfront and the restaurant publishes reservations up to 14 days ahead.",
    access: "300 N Lasalle, Chicago, IL 60654. Reservations open 14 days ahead at midnight. Boat docking offered. The map mark sits at the approximate address position from the US Census Geocoder, not a verified entrance.",
    cadence: "standing scene",
    sources: ["https://www.naiarestaurant.com/food-drink/", "https://www.naiarestaurant.com/location/naia/", "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=300%2BN%2BLaSalle%2BSt%2C%2BChicago%2C%2BIL&benchmark=Public_AR_Current&format=json", "https://www.opentable.com"],
    anchor: [-9.6, -356.8],
    mark: { kind: "awning", center: [-9.6, -356.8], heading: -0.1, width: 7.0 },
    selectedMark: { kind: "storefront", center: [-9.6, -356.8], heading: -0.1, width: 16.0 },
    minimumZoom: 0.05,
  },
  {
    id: "restaurant-gibsons-italia",
    category: "restaurant",
    name: "Gibsons Italia",
    neighborhood: "River North",
    lead: "A modern Italian steakhouse on Canal Street.",
    listing: "listed on the public OpenTable weekly most-booked list, checked October 30, 2026 at rank 4",
    detail: "The operator's menu pairs Italian dishes with American steakhouse classics, including seafood, risotto, vegetables and gold-extruded pasta alongside its beef selection.",
    access: "233 N Canal St, Chicago, IL 60654. The map mark sits at the approximate address position from the US Census Geocoder, not a verified entrance.",
    cadence: "standing scene",
    sources: ["https://gibsonsitalia.com/", "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=233%2BN%2BCanal%2BSt%2C%2BChicago%2C%2BIL&benchmark=Public_AR_Current&format=json", "https://www.opentable.com"],
    anchor: [-603.4, -144.3],
    mark: { kind: "awning", center: [-603.4, -144.3], heading: -1.2, width: 7.0 },
    selectedMark: { kind: "storefront", center: [-603.4, -144.3], heading: -1.2, width: 16.0 },
    minimumZoom: 0.05,
  },
  {
    id: "restaurant-roberts-pizza",
    category: "restaurant",
    name: "Robert’s Pizza and Dough Company",
    neighborhood: "Streeterville",
    lead: "Brick-oven, thin-crust pizza beside the Ogden Slip.",
    listing: "listed on the public OpenTable weekly most-booked list, checked October 30, 2026 at rank 5",
    detail: "The operator says its brick-oven dough reflects a twenty-year effort. The patio looks over the river, and entrances are on Illinois and McClurg.",
    access: "465 N McClurg Ct, Chicago IL, along the Ogden Slip. Entrances on Illinois and McClurg. 312-265-1328. The map mark sits at the approximate address position from the US Census Geocoder, not a verified entrance.",
    cadence: "standing scene",
    sources: ["https://robertspizza.com/", "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=465%2BN%2BMcClurg%2BCt%2C%2BChicago%2C%2BIL&benchmark=Public_AR_Current&format=json", "https://www.opentable.com"],
    anchor: [1237.3, -700.7],
    mark: { kind: "awning", center: [1237.3, -700.7], heading: -1.3, width: 7.0 },
    selectedMark: { kind: "storefront", center: [1237.3, -700.7], heading: -1.3, width: 16.0 },
    minimumZoom: 0.05,
  },
  {
    id: "seasonal-spring-desusable-bridge",
    category: "seasonal",
    name: "DuSable Bridge and movable bridges",
    neighborhood: "Near North Side",
    lead: "A Chicago-style bascule leaf lifts like a seesaw over the river.",
    detail: "Chicago-style bascule bridges pivot their leaves on axles and use heavy counterweights below the deck in riverbank pits. This field note explains the movable-bridge form; the scene is an illustration, not a live bridge opening.",
    cadence: "preview scene",
    sources: ["https://www.architecture.org/online-resources/stories-of-chicago/chicagos-movable-bridges"],
    anchor: [655.7, -311.0],
    mark: { kind: "segment", start: [655.7, -415.0], end: [719.6, -414.3] },
    selectedMark: { kind: "segment", start: [655.7, -415.0], end: [719.6, -414.3] },
    minimumZoom: 0.04,
  },
  {
    id: "seasonal-spring-jackson-park-blossoms",
    category: "seasonal",
    name: "Jackson Park cherry blossoms",
    neighborhood: "Hyde Park",
    lead: "About 200 pink and white cherry trees surround the Columbian Basin.",
    detail: "The Chicago Park District describes about 200 pink and white cherry trees around Jackson Park's Columbian Basin. Peak bloom typically falls in late April to early May and lasts 6 to 14 days, depending on weather. Trees also grow on Wooded Island and in Osaka Garden.",
    cadence: "recurring event",
    sources: ["https://www.chicagoparkdistrict.com/cherry-blossoms"],
    anchor: [4440.5, 11018.2],
    mark: { kind: "ring", ring: [
        [4336.8, 10148.5],
        [4338.8, 10357.3],
        [4509.3, 10635.0],
        [4583.5, 11076.5],
        [4780.1, 11527.0],
        [4781.1, 11635.9],
        [4696.8, 11845.6],
        [4749.0, 12103.3],
        [4726.9, 12155.3],
        [4759.0, 12185.2],
        [5057.9, 12137.3],
        [5161.1, 12148.3],
        [5424.9, 12349.1],
        [3854.4, 12367.0],
        [3824.3, 11315.2],
        [4000.8, 11314.2],
        [3998.8, 11193.4],
        [3955.7, 10987.6],
        [3949.7, 10754.8],
        [3815.3, 10798.8],
        [3814.3, 10161.5],
      ] },
    selectedMark: { kind: "ring", ring: [
        [4336.8, 10148.5],
        [4338.8, 10357.3],
        [4509.3, 10635.0],
        [4583.5, 11076.5],
        [4780.1, 11527.0],
        [4781.1, 11635.9],
        [4696.8, 11845.6],
        [4749.0, 12103.3],
        [4726.9, 12155.3],
        [4759.0, 12185.2],
        [5057.9, 12137.3],
        [5161.1, 12148.3],
        [5424.9, 12349.1],
        [3854.4, 12367.0],
        [3824.3, 11315.2],
        [4000.8, 11314.2],
        [3998.8, 11193.4],
        [3955.7, 10987.6],
        [3949.7, 10754.8],
        [3815.3, 10798.8],
        [3814.3, 10161.5],
      ] },
    minimumZoom: 0.1,
  },
  {
    id: "seasonal-spring-the-606",
    category: "seasonal",
    name: "The 606 and Bloomingdale Trail",
    neighborhood: "Wicker Park",
    lead: "An elevated trail connects to four neighborhood parks.",
    detail: "The elevated Bloomingdale Trail is the centerpiece of The 606. It connects to four neighborhood parks at ground level, an observatory and art installations, with room for biking, running and walking.",
    cadence: "standing scene",
    sources: ["https://www.chicagoparkdistrict.com/606"],
    anchor: [-3336.6, -3198.8],
    mark: { kind: "ring", ring: [
        [-2940.9, -3280.5],
        [-3748.2, -3241.5],
        [-3801.4, -3269.5],
        [-3932.7, -3268.5],
        [-4154.4, -3242.5],
        [-4153.4, -3219.6],
        [-4177.4, -3239.5],
        [-7279.3, -3185.6],
        [-7300.3, -3214.6],
        [-6841.0, -3207.6],
        [-6607.4, -3224.6],
        [-6593.3, -3260.5],
        [-6456.9, -3217.6],
        [-6322.6, -3215.6],
        [-4216.6, -3245.5],
        [-4170.4, -3274.5],
        [-4154.4, -3253.5],
        [-3749.2, -3283.5],
        [-3635.9, -3259.5],
      ] },
    selectedMark: { kind: "ring", ring: [
        [-2940.9, -3280.5],
        [-3748.2, -3241.5],
        [-3801.4, -3269.5],
        [-3932.7, -3268.5],
        [-4154.4, -3242.5],
        [-4153.4, -3219.6],
        [-4177.4, -3239.5],
        [-7279.3, -3185.6],
        [-7300.3, -3214.6],
        [-6841.0, -3207.6],
        [-6607.4, -3224.6],
        [-6593.3, -3260.5],
        [-6456.9, -3217.6],
        [-6322.6, -3215.6],
        [-4216.6, -3245.5],
        [-4170.4, -3274.5],
        [-4154.4, -3253.5],
        [-3749.2, -3283.5],
        [-3635.9, -3259.5],
      ] },
    minimumZoom: 0.12,
  },
  {
    id: "public-space-wacker-esplanade",
    category: "public-space",
    name: "Wacker Drive Esplanade",
    neighborhood: "The Loop",
    lead: "The public esplanade on the river's south bank between Michigan and Wabash.",
    detail: "The City's Individual Landmarks record covers this esplanade together with the Michigan Avenue Bridge, at the south side of the Chicago River between Michigan and Wabash, with the landmark designation dates 1920 and 1926. The mark traces the recorded boundary, so the public space reads as a place on the bank rather than a label on the water.",
    cadence: "standing scene",
    sources: ["https://data.cityofchicago.org/d/uct4-hrvh"],
    anchor: [637.2, -417.6],
    mark: { kind: "ring", ring: [
        [515.6, -273.1],
        [497.7, -313.0],
        [543.9, -374.0],
        [578.0, -395.8],
        [630.4, -417.2],
        [655.7, -415.0],
        [672.8, -511.4],
        [667.2, -516.9],
        [665.9, -532.5],
        [683.8, -563.1],
        [683.8, -593.3],
        [708.5, -594.2],
        [707.5, -554.9],
        [715.7, -543.3],
        [717.2, -533.7],
        [710.9, -513.5],
        [698.7, -501.6],
        [683.7, -415.7],
        [719.6, -414.3],
        [720.2, -364.9],
        [630.7, -365.4],
        [613.5, -373.9],
        [609.4, -388.2],
        [598.8, -387.9],
      ] },
    selectedMark: { kind: "ring", ring: [
        [515.6, -273.1],
        [497.7, -313.0],
        [543.9, -374.0],
        [578.0, -395.8],
        [630.4, -417.2],
        [655.7, -415.0],
        [672.8, -511.4],
        [667.2, -516.9],
        [665.9, -532.5],
        [683.8, -563.1],
        [683.8, -593.3],
        [708.5, -594.2],
        [707.5, -554.9],
        [715.7, -543.3],
        [717.2, -533.7],
        [710.9, -513.5],
        [698.7, -501.6],
        [683.7, -415.7],
        [719.6, -414.3],
        [720.2, -364.9],
        [630.7, -365.4],
        [613.5, -373.9],
        [609.4, -388.2],
        [598.8, -387.9],
      ] },
    minimumZoom: 0.05,
  },
];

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
  lead: "A City footprint outline at " + building.city?.address + ".",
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
