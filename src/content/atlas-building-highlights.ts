/**
 * Building identity and motion data for the Atlas highlights layer.
 *
 * Every outline is a City of Chicago building footprint, matched offline by
 * normalized address and footprint overlap against the August 2015 Building
 * Footprints snapshot (dataset syp8-uezg) and confirmed against the current
 * Individual Landmarks data or an authoritative architectural source, cited
 * per entry. The August 2015 snapshot was compared with the current footprint
 * map view (hz9b-7nh8) for record status, end dates and record names; renamed
 * records keep the name the record carries and the change is listed below.
 *
 * Coordinates are the shared local metres of the riverfront scene, the same
 * frame as riverPoint in src/lib/atlas-river-cta.ts: x grows east, z grows
 * south, y is up, one unit is one metre, origin 41.8848 N 87.6325 W. Rings are
 * open, at most 24 vertices, counter-clockwise in the x-z plane. Convert to
 * longitude and latitude with coordinateFromRiver in the same module.
 *
 * Willis Tower also ships its three setback rings, traced from the nine-tube
 * grid in src/content/willis-tower.ts at the 200, 260 and 355 m stage heights.
 *
 * Camera anchors are the authored riverfront scene camera aims for the six
 * landmarks that carry them in content/river-landmarks.ts; ground anchors are
 * the area centroid of the matched footprint. No label anchor is verified, so
 * none is shipped and the renderer keeps placing labels.
 *
 * Coverage notes, one per data caveat found during matching:
 * - Willis Tower: the City record still carries the former Sears Tower name.
 * - One Eleven: the City record at 101-111 W Wacker Dr still carries the Waterview
 *   Tower name with status PROPOSED, which is stale, since the residential tower
 *   opened in 2014 per the developer and the Skyscraper Center. The 51-story 111
 *   SOUTH WACKER record is a different building and stays rejected.
 * - 353 North Clark: the record stands PROPOSED in the snapshot while carrying
 *   46 stories and year built 2008, and no owner page was reachable to date
 *   the opening.
 * - CNA Center: the City record name is CNA Plaza at 325 S Wabash Ave while the
 *   authored art keeps its own name, and no owner page was reachable.
 * - Chicago Board of Trade: a second City record covers the 1983 annex at
 *   400 S La Salle (bldg 814836); this entry matches the 1930 landmark tower
 *   (Individual Landmarks L-14) because that is the authored art.
 * - Hancock Center: the footprint sits north of the authored riverfront scene
 *   extent (scene north bound -1470 m), so the renderer decides its placement.
 * - Two Prudential Plaza, CNA Center and 353 North Clark: no building owner or
 *   architectural page was reachable during matching, so the confirming source is
 *   the current footprint map view carrying the same record and the identity rests
 *   on the City record's own name, address, story count and year built.
 * - The name index in content/atlas-building-name-index.json covers only the
 *   bounded downtown box the matching downloaded, never the full archive.
 */

export type AtlasBuildingMotion = {
  id: "outline-trace" | "outline-reverse" | "outline-halves" | "outline-long-edges" | "outline-concave-corner" | "setback-trace" | "towers-in-succession" | "clock-tower" | "balcony-sweep";
  /** A verified building feature or a map-outline treatment. */
  reason: string;
  order?: "west-to-east" | "east-to-west" | "north-to-south" | "sequential";
  /** towers-in-succession only. */
  staggerMs?: number;
};

export type AtlasBuildingCityRef = {
  /** BLDG_ID in the City of Chicago Building Footprints dataset (syp8-uezg). */
  bldgId: number;
  /** Normalized address from the record. */
  address: string;
  /** BLDG_NAME1 as the record stands, which may carry a former name. */
  recordName?: string;
  /** YEAR_BUILT from the record, omitted when the record carries 0. */
  yearBuilt?: number;
  /** BLDG_STATU in the August 2015 snapshot. */
  status?: string;
  /** Labels a stale or otherwise caveated status, e.g. PROPOSED past the opening date. */
  statusNote?: string;
};

export type AtlasBuildingHighlight = {
  /** Stable slug, the selection key from CTA stops, Explore, the list, Dispatch. */
  id: string;
  /** Authored name as it stands in content/atlas.json and the walkthrough. */
  name: string;
  aliases?: readonly string[];
  /** Sourced concise place description when the Atlas landmark record has none. */
  feature?: string;
  /** Grouped place id, e.g. "marina-city", "wrigley-building". */
  group?: string;
  city?: AtlasBuildingCityRef;
  /** Footprint ring in the shared local metres [x, z], open and simplified. */
  outline: readonly (readonly [number, number])[];
  /** Ground anchor at the footprint centroid, camera anchor when authored. */
  anchors?: { ground: readonly [number, number, number]; camera?: readonly [number, number, number] };
  motion: AtlasBuildingMotion;
  /** Willis Tower setback rings with the height each one is drawn at. */
  setbacks?: readonly { height: number; ring: readonly (readonly [number, number])[] }[];
  sources: readonly string[];
};

export const ATLAS_BUILDING_FRAME = {
  originLat: 41.8848,
  originLon: -87.6325,
  projection: "atlas-river-cta local linearization",
  axes: "x east metres, z south metres, y up",
} as const;

export const ATLAS_BUILDING_HIGHLIGHTS = [
  {
    id: "willis-tower",
    name: "Willis Tower",
    aliases: ["Sears Tower"],
    city: { bldgId: 358897, address: "205-233 S Wacker Dr", recordName: "SEARS TOWER", yearBuilt: 1974, status: "ACTIVE" },
    outline: [
      [-316.9, 680.3],
      [-316.1, 622.1],
      [-242.2, 621.3],
      [-242.0, 694.6],
      [-317.0, 697.2],
    ],
    setbacks: [
      { height: 200, ring: [
        [-271.0, 668.5],
        [-271.0, 691.4],
        [-293.9, 691.4],
        [-316.7, 691.4],
        [-316.7, 668.5],
        [-316.7, 645.7],
        [-293.9, 645.7],
        [-293.9, 622.8],
        [-271.0, 622.8],
        [-248.1, 622.8],
        [-248.1, 645.7],
        [-248.1, 668.5],
      ] },
      { height: 260, ring: [
        [-293.9, 645.7],
        [-293.9, 622.8],
        [-271.0, 622.8],
        [-271.0, 645.7],
        [-248.1, 645.7],
        [-248.1, 668.5],
        [-271.0, 668.5],
        [-271.0, 691.4],
        [-293.9, 691.4],
        [-293.9, 668.5],
        [-316.7, 668.5],
        [-316.7, 645.7],
      ] },
      { height: 355, ring: [
        [-316.7, 668.5],
        [-316.7, 645.7],
        [-293.9, 645.7],
        [-271.0, 645.7],
        [-271.0, 668.5],
        [-293.9, 668.5],
      ] },
    ],
    anchors: { ground: [-279.5, 0, 658.9], camera: [-282.44, 234.00, 657.10] },
    motion: { id: "setback-trace", order: "sequential", reason: "the bundled tubes step back at the 50th, 66th and 90th floors, so the trace walks the setback rings up the tower in turn" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://www.som.com/projects/willis-tower-formerly-sears-tower/"],
  },
  {
    id: "hancock-center",
    name: "Hancock Center",
    aliases: ["John Hancock Center", "875 North Michigan Avenue"],
    city: { bldgId: 331204, address: "875 N Michigan Ave", recordName: "JOHN HANCOCK CENTER", yearBuilt: 1969, status: "ACTIVE" },
    outline: [
      [853.4, -1524.5],
      [846.4, -1526.7],
      [843.3, -1530.0],
      [841.3, -1534.2],
      [824.2, -1534.2],
      [824.4, -1531.0],
      [741.6, -1529.3],
      [740.5, -1582.6],
      [823.1, -1584.4],
      [824.2, -1541.2],
      [838.2, -1541.7],
      [846.8, -1548.5],
      [854.0, -1550.4],
      [860.9, -1548.1],
      [865.6, -1542.3],
      [866.5, -1537.4],
      [864.2, -1529.9],
      [858.3, -1525.4],
    ],
    anchors: { ground: [790.8, 0, -1554.4] },
    motion: { id: "outline-halves", reason: "the matched City footprint is an irregular perimeter, so its two outline halves arrive in sequence without implying façade detail" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://875northmichiganavenue.com/"],
  },
  {
    id: "aon-center",
    name: "Aon Center",
    aliases: ["Aon Centre", "Amoco Building", "Standard Oil Building"],
    city: { bldgId: 353242, address: "200 E Randolph St", recordName: "AON CENTRE", yearBuilt: 1972, status: "ACTIVE" },
    outline: [
      [889.5, -23.7],
      [888.1, -25.1],
      [888.0, -29.2],
      [883.9, -29.1],
      [882.7, -30.3],
      [881.8, -76.0],
      [883.0, -77.2],
      [887.2, -77.3],
      [887.2, -81.6],
      [888.6, -82.8],
      [934.0, -83.5],
      [935.4, -82.3],
      [935.5, -78.2],
      [939.6, -78.1],
      [941.0, -76.9],
      [941.6, -31.3],
      [940.3, -30.1],
      [936.1, -30.0],
      [936.3, -25.9],
      [935.0, -24.5],
    ],
    anchors: { ground: [911.8, 0, -53.7] },
    motion: { id: "outline-long-edges", reason: "the matched City footprint is a broad quadrilateral, so its two longest perimeter edges lead the map-outline reveal" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://www.aon.com/"],
  },
  {
    id: "two-prudential-plaza",
    name: "Two Prudential Plaza",
    city: { bldgId: 815725, address: "180 N Stetson Ave", recordName: "TWO PRUDENTIAL PLAZA", yearBuilt: 1990, status: "ACTIVE" },
    outline: [
      [832.6, -40.3],
      [793.6, -40.2],
      [793.1, -96.1],
      [832.2, -96.4],
    ],
    anchors: { ground: [812.9, 0, -68.3] },
    motion: { id: "outline-halves", reason: "the matched City footprint is a compact quadrilateral, so its two outline halves arrive in sequence without implying façade detail" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://data.cityofchicago.org/d/hz9b-7nh8"],
  },
  {
    id: "marina-city-east",
    name: "Marina City (east)",
    group: "marina-city",
    city: { bldgId: 351489, address: "300 N State St", recordName: "MARINA CITY", status: "ACTIVE" },
    outline: [
      [338.4, -358.5],
      [330.6, -359.6],
      [325.5, -362.6],
      [320.5, -368.5],
      [318.4, -375.4],
      [318.9, -382.0],
      [323.2, -390.0],
      [327.8, -393.6],
      [335.3, -396.0],
      [342.5, -395.3],
      [349.3, -391.6],
      [353.2, -387.2],
      [355.9, -379.1],
      [355.4, -372.5],
      [351.1, -364.6],
      [345.3, -360.3],
    ],
    anchors: { ground: [337.1, 0, -377.3], camera: [305.90, 85.00, -364.60] },
    motion: { id: "towers-in-succession", order: "east-to-west", staggerMs: 240, reason: "two corncob towers share one base on the river bend, so the reveal walks from the east tower to the west tower with a short stagger" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://bertrandgoldberg.org/"],
  },
  {
    id: "marina-city-west",
    name: "Marina City (west)",
    group: "marina-city",
    city: { bldgId: 351634, address: "300 N State St", recordName: "MARINA CITY", yearBuilt: 1962, status: "ACTIVE" },
    outline: [
      [281.6, -331.4],
      [273.8, -332.3],
      [267.6, -336.1],
      [263.3, -341.7],
      [261.3, -349.4],
      [262.2, -355.8],
      [266.0, -362.6],
      [271.7, -367.0],
      [278.7, -368.9],
      [285.7, -368.1],
      [292.1, -364.7],
      [296.6, -359.1],
      [298.9, -352.3],
      [297.9, -343.9],
      [294.6, -338.1],
      [289.7, -333.9],
    ],
    anchors: { ground: [280.1, 0, -350.1] },
    motion: { id: "towers-in-succession", order: "east-to-west", staggerMs: 240, reason: "two corncob towers share one base on the river bend, so the reveal walks from the east tower to the west tower with a short stagger" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://bertrandgoldberg.org/"],
  },
  {
    id: "trump-international-hotel-and-tower",
    name: "Trump International Hotel and Tower",
    aliases: ["Trump Tower"],
    city: { bldgId: 834535, address: "401-413 N Wabash Ave", recordName: "TRUMP TOWER", yearBuilt: 2005, status: "ACTIVE" },
    outline: [
      [462.6, -445.2],
      [508.1, -485.9],
      [505.2, -486.3],
      [504.8, -490.0],
      [505.6, -498.8],
      [507.5, -502.1],
      [516.3, -504.5],
      [520.3, -503.4],
      [523.6, -500.5],
      [533.5, -498.9],
      [537.1, -496.3],
      [541.1, -488.6],
      [541.2, -454.5],
      [487.6, -403.2],
      [485.4, -405.4],
      [483.6, -404.0],
      [472.6, -404.8],
      [466.0, -411.1],
      [465.1, -428.3],
      [463.2, -429.5],
    ],
    anchors: { ground: [503.5, 0, -452.7] },
    motion: { id: "outline-reverse", reason: "the matched City footprint has an angled perimeter, so selection retraces that outline from the opposite end" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://trumphotels.com/chicago"],
  },
  {
    id: "cna-center",
    name: "CNA Center",
    city: { bldgId: 360907, address: "325-333 S Wabash Ave", recordName: "CNA PLAZA", yearBuilt: 1972, status: "ACTIVE" },
    outline: [
      [550.1, 857.5],
      [549.5, 788.1],
      [589.1, 787.7],
      [589.7, 857.2],
    ],
    anchors: { ground: [569.6, 0, 822.6] },
    motion: { id: "outline-long-edges", reason: "the matched City footprint is a narrow quadrilateral, so its two longest perimeter edges lead the map-outline reveal" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://data.cityofchicago.org/d/hz9b-7nh8"],
  },
  {
    id: "one-eleven",
    name: "One Eleven (former Wolf Point)",
    aliases: ["OneEleven", "Waterview Tower"],
    city: { bldgId: 857901, address: "101-111 W Wacker Dr", recordName: "Waterview Tower", yearBuilt: 2007, status: "PROPOSED", statusNote: "stale: PROPOSED in the August 2015 snapshot while the residential tower opened in 2014 per the developer and the Skyscraper Center completion date" },
    outline: [
      [117.4, -214.5],
      [116.7, -172.1],
      [70.5, -172.8],
      [67.6, -213.8],
    ],
    anchors: { ground: [93.2, 0, -193.6] },
    motion: { id: "outline-reverse", reason: "the matched City footprint is a compact quadrilateral, so selection retraces that outline from the opposite end" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://www.relatedmidwest.com/our-company/properties/oneeleven", "https://www.skyscrapercenter.com/building/oneeleven/14291"],
  },
  {
    id: "wrigley-building-south-tower",
    name: "Wrigley Building (south tower)",
    group: "wrigley-building",
    city: { bldgId: 885680, address: "400 N Michigan Ave", recordName: "WRIGLEY BUILDING", status: "ACTIVE" },
    outline: [
      [653.5, -535.7],
      [655.0, -533.5],
      [631.9, -500.7],
      [609.1, -497.8],
      [608.3, -524.8],
      [649.2, -535.1],
      [649.8, -536.1],
    ],
    anchors: { ground: [627.7, 0, -516.9] },
    motion: { id: "clock-tower", reason: "the clock tower is the taller south record at 400 N Michigan, 27 stories against the 18-story north addition, so a group selection highlights the south member first" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://data.cityofchicago.org/d/uct4-hrvh"],
  },
  {
    id: "wrigley-building-north-tower",
    name: "Wrigley Building (north tower)",
    group: "wrigley-building",
    city: { bldgId: 885681, address: "410 N Michigan Ave", recordName: "WRIGLEY BUILDING NORTH ADDITION", status: "ACTIVE" },
    outline: [
      [653.5, -535.7],
      [649.8, -536.1],
      [661.0, -554.1],
      [607.5, -541.7],
      [606.8, -578.8],
      [674.4, -580.2],
      [675.5, -578.2],
      [666.6, -555.9],
    ],
    anchors: { ground: [637.7, 0, -563.5], camera: [431.90, 45.00, -761.80] },
    motion: { id: "outline-halves", reason: "the matched City footprint is a long perimeter, so its two outline halves arrive in sequence without implying façade detail" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://data.cityofchicago.org/d/uct4-hrvh"],
  },
  {
    id: "tribune-tower",
    name: "Tribune Tower",
    city: { bldgId: 348741, address: "435-445 N Michigan Ave", recordName: "TRIBUNE TOWER", yearBuilt: 1925, status: "ACTIVE" },
    outline: [
      [721.8, -605.6],
      [718.0, -609.4],
      [717.7, -631.1],
      [721.2, -634.8],
      [737.5, -635.0],
      [737.5, -648.3],
      [718.6, -648.1],
      [716.6, -649.2],
      [715.9, -668.7],
      [716.8, -670.2],
      [807.7, -672.4],
      [808.3, -606.5],
    ],
    anchors: { ground: [764.5, 0, -638.7], camera: [553.70, 52.00, -838.80] },
    motion: { id: "outline-concave-corner", reason: "the matched City footprint has an inset corner, so the map-outline reveal begins at that corner" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://data.cityofchicago.org/d/uct4-hrvh", "https://www.tribunetower.com/"],
  },
  {
    id: "chicago-board-of-trade",
    name: "Chicago Board of Trade",
    city: { bldgId: 868402, address: "141 W Jackson Blvd", yearBuilt: 1930, status: "ACTIVE" },
    outline: [
      [46.5, 796.3],
      [49.3, 865.4],
      [41.5, 865.6],
      [41.7, 868.7],
      [0.2, 869.9],
      [0.2, 866.2],
      [-2.2, 866.2],
      [-3.9, 881.6],
      [-6.9, 881.7],
      [-5.2, 866.3],
      [-7.2, 866.3],
      [-7.3, 862.2],
      [-10.9, 862.3],
      [-12.1, 812.1],
      [-6.3, 812.0],
      [-7.8, 751.5],
      [45.1, 750.1],
    ],
    anchors: { ground: [18.9, 0, 811.6], camera: [2.00, 64.00, 750.00] },
    motion: { id: "outline-concave-corner", reason: "the matched City footprint has an inset corner, so the map-outline reveal begins at that corner" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://data.cityofchicago.org/d/uct4-hrvh"],
  },
  {
    id: "monadnock-building",
    name: "Monadnock Building",
    city: { bldgId: 360441, address: "53 W Jackson Blvd", recordName: "MONADNOCK BLDG", yearBuilt: 1891, status: "ACTIVE" },
    outline: [
      [235.0, 869.5],
      [233.3, 806.1],
      [235.1, 806.1],
      [233.3, 746.5],
      [254.2, 745.9],
      [257.7, 868.9],
    ],
    anchors: { ground: [245.1, 0, 809.0] },
    motion: { id: "outline-long-edges", reason: "the matched City footprint is long and narrow, so its two longest perimeter edges lead the map-outline reveal" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://data.cityofchicago.org/d/uct4-hrvh"],
  },
  {
    id: "fisher-building",
    name: "Fisher Building",
    city: { bldgId: 814824, address: "343 S Dearborn St", recordName: "FISHER BUILDING", yearBuilt: 1906, status: "ACTIVE" },
    outline: [
      [301.9, 819.1],
      [303.2, 867.0],
      [280.9, 867.6],
      [279.6, 819.6],
    ],
    anchors: { ground: [291.4, 0, 843.3] },
    motion: { id: "outline-long-edges", reason: "the matched City footprint is a narrow quadrilateral, so its two longest perimeter edges lead the map-outline reveal" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://data.cityofchicago.org/d/uct4-hrvh"],
  },
  {
    id: "353-north-clark",
    name: "353 North Clark",
    city: { bldgId: 886000, address: "353 N Clark St", recordName: "353 NORTH CLARK", yearBuilt: 2008, status: "PROPOSED" },
    outline: [
      [225.7, -476.3],
      [228.0, -422.3],
      [163.6, -421.9],
      [161.4, -440.8],
      [138.8, -441.3],
      [135.1, -443.2],
      [135.1, -470.9],
      [142.4, -474.9],
    ],
    anchors: { ground: [185.2, 0, -450.7] },
    motion: { id: "outline-reverse", reason: "the matched City footprint has a stepped perimeter, so selection retraces that outline from the opposite end" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://data.cityofchicago.org/d/hz9b-7nh8"],
  },
  {
    id: "aqua-tower",
    name: "Aqua Tower",
    city: { bldgId: 883629, address: "225 N Columbus Dr", recordName: "AQUA", yearBuilt: 2008, status: "ACTIVE" },
    outline: [
      [1002.8, -207.7],
      [1002.2, -212.1],
      [1016.5, -213.3],
      [1051.3, -214.4],
      [1065.0, -212.6],
      [1065.9, -177.4],
      [1033.8, -175.1],
      [1002.6, -177.2],
    ],
    anchors: { ground: [1034.2, 0, -194.8], camera: [838.10, 95.00, -369.40] },
    motion: { id: "balcony-sweep", reason: "the cantilevered balcony bands wrap the core in waves, so the trace sweeps the wavy perimeter instead of walking it flat" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://studiogang.com/project/aqua/"],
  },
  {
    id: "merchandise-mart",
    name: "Merchandise Mart",
    feature: "A 3.7-million-square-foot design center and commercial building, spanning two city blocks and rising 25 stories.",
    city: { bldgId: 351004, address: "350 N Wells St", recordName: "MERCHANDISE MART", yearBuilt: 1933, status: "ACTIVE" },
    outline: [
      [-326.4, -399.1],
      [-356.2, -448.6],
      [-351.8, -459.7],
      [-341.9, -456.5],
      [-143.0, -463.8],
      [-138.3, -459.6],
      [-136.9, -371.8],
      [-141.5, -367.0],
      [-210.8, -367.9],
      [-237.7, -363.8],
      [-242.5, -368.4],
      [-309.2, -363.6],
    ],
    anchors: { ground: [-235.7, 0, -415.3] },
    motion: { id: "outline-halves", reason: "the matched City footprint spans a broad perimeter, so its two outline halves arrive in sequence without implying façade detail" },
    sources: ["https://data.cityofchicago.org/d/syp8-uezg", "https://themart.com/"],
  },
] as const;

export const ATLAS_BUILDING_HIGHLIGHT_BY_ID: Record<string, AtlasBuildingHighlight> =
  Object.fromEntries(ATLAS_BUILDING_HIGHLIGHTS.map((entry) => [entry.id, entry]));
