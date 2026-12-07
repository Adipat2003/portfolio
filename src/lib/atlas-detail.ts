// The finest level of the Atlas: gen-map chunks streamed from the local corpus
// and converted to the renderer's 8-float vertex layout (position, normal,
// material, seed). Selection follows the displayed frustum and projected size.

export type DetailChunk = readonly [
  uri: string, west: number, east: number, north: number, south: number,
  minUp: number, maxUp: number, nodes: number, bytes: number,
];

export type DetailArea = {
  origin: readonly [longitude: number, latitude: number];
  bounds: readonly [west: number, east: number, north: number, south: number];
  /** [constant, x, y, z] rows mapping source east/up/south metres to Atlas metres. */
  toAtlas: readonly [number, number, number, number, number, number, number, number,
    number, number, number, number];
  chunks: readonly DetailChunk[];
};

export type DetailIndex = {
  schemaVersion: number;
  cellMetres: number;
  areas: Record<string, DetailArea>;
  landmarkBuildings: readonly number[];
  legacySceneBounds: readonly [number, number, number, number];
  stats: { areas: number; chunks: number; nodes: number; bytes: number };
};

export type DetailCamera = {
  eye: readonly [number, number, number];
  right: readonly [number, number, number];
  up: readonly [number, number, number];
  back: readonly [number, number, number];
  focal: readonly [number, number];
  shift: number;
  depthOf: (point: readonly [number, number, number]) => number;
  project: (point: readonly [number, number, number]) => number[];
};

const CORPUS_PORT = 8787;

/** The local corpus server, or null when this build has no full-detail source. */
export function detailOrigin(): string | null {
  if (typeof window === "undefined") return null;
  const override = (window as Window & { __ATLAS_DETAIL_SERVER__?: string }).__ATLAS_DETAIL_SERVER__;
  if (override) return override.replace(/\/$/, "");
  const local = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
  return local ? `${window.location.protocol}//${window.location.hostname}:${CORPUS_PORT}` : null;
}

let indexPromise: Promise<DetailIndex | null> | null = null;

export function loadDetailIndex(origin = detailOrigin()): Promise<DetailIndex | null> {
  if (!origin) return Promise.resolve(null);
  indexPromise ??= fetch(`${origin}/index.json`)
    .then((response) => response.ok ? response.json() as Promise<DetailIndex> : null)
    .catch(() => null);
  return indexPromise;
}

const VISIBLE = { asphalt: 23, sidewalk: 24, marking: 25, roof: 0, foliage: 5 } as const;

// Shader material ids, matching the vocabulary in scripts/atlas-river-mesh.py.
const ROOF = 0, GLASS = 1, STONE = 2, DARK_GLASS = 3, RIVER = 4, FOLIAGE = 5,
  BRIDGE = 7, LAND = 8, PAVING = 9, LIGHT_STONE = 16, GRAPHITE_GLASS = 17,
  WARM_MASONRY = 18, AQUAMARINE_GLASS = 19, SULLIVAN_FACADE = 20, THOMPSON_FACADE = 21;

/** Ported from river.building_material so the corpus matches the baked facades. */
export function buildingMaterial(tags: Record<string, string>, osmId: number): number {
  const facade = FACADE_MATERIALS.get(osmId);
  if (facade !== undefined) return facade;
  const material = String(tags["building:material"] ?? "").toLowerCase();
  const color = String(tags["building:colour"] ?? "").toLowerCase();
  if (color === "black" || color === "#000000" || color === "darkgray" || color === "darkgrey") return DARK_GLASS;
  if (material.includes("glass") || color === "blue" || color === "lightblue" || color === "darkblue") return GLASS;
  if (material || color || (tags.building && ["house", "retail", "church", "school"].includes(tags.building))) return STONE;
  return [STONE, STONE, GLASS, DARK_GLASS][((osmId % 4) + 4) % 4];
}

const FACADE_MATERIALS = new Map<number, number>([
  [108240968, LIGHT_STONE], [1178167014, LIGHT_STONE], // City Hall/County Building granite
  [685519267, LIGHT_STONE], [685519269, LIGHT_STONE], [685519270, LIGHT_STONE],
  [1425860168, LIGHT_STONE], [1425860169, LIGHT_STONE], // Board of Trade Indiana limestone
  [64391487, GRAPHITE_GLASS], [73693773, GRAPHITE_GLASS], [73743541, GRAPHITE_GLASS], // Federal Center
  [73671128, WARM_MASONRY], [124865455, WARM_MASONRY], // Monadnock brick and Marquette terra cotta
  [145203366, AQUAMARINE_GLASS], // Inland Steel
  [148164109, SULLIVAN_FACADE], [148164116, SULLIVAN_FACADE], // Terra cotta over cast iron
  [230926922, THOMPSON_FACADE], // Historic blue glazing and salmon trim
]);

/** Corpus material names map onto the shader's material vocabulary. */
const MATERIAL_STYLES: Record<string, number> = {
  "OSM_Terrain": LAND,
  "OSM_Water": RIVER,
  "OSM_Pool": RIVER,
  "OSM_Road": VISIBLE.asphalt,
  "OSM_Marking": VISIBLE.marking,
  "OSM_Curb": VISIBLE.sidewalk,
  "OSM_Bridge": BRIDGE,
  "OSM_Path": PAVING, "OSM_Rail": PAVING, "OSM_Concrete": PAVING, "OSM_Plaza": PAVING,
  "OSM_Parking": PAVING, "OSM_Platform": PAVING, "OSM_Tunnel": PAVING,
  "OSM_Pitch_Court": PAVING, "OSM_Playground": PAVING,
  "OSM_Building_Roof": ROOF, "OSM_Building_Roof_Plain": ROOF,
  "OSM_Tree_Leaves": FOLIAGE, "OSM_Tree_Leaves_Poplar": FOLIAGE,
  "OSM_Tree_Leaves_Conifer": FOLIAGE, "OSM_Hedge": FOLIAGE,
  "OSM_Pitch_Grass": FOLIAGE, "OSM_Golf_Green": FOLIAGE,
  "OSM_Tree_Trunk": STONE, "OSM_Fence": STONE, "OSM_Barrier_Wall": STONE,
  "OSM_Metal": STONE, "OSM_Wood": STONE, "OSM_Bin": STONE, "OSM_Wire": STONE,
  "OSM_Tower": STONE, "OSM_Rock": STONE, "OSM_Stone": STONE, "OSM_Sign": GLASS,
};

const COMPONENT_BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const COMPONENT_COUNT: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

type Gltf = {
  json: Record<string, any>;
  binary: ArrayBuffer;
};

function parseGlb(buffer: ArrayBuffer): Gltf | null {
  if (buffer.byteLength < 28) return null;
  const header = new DataView(buffer);
  if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2
    || header.getUint32(8, true) !== buffer.byteLength
    || header.getUint32(16, true) !== 0x4e4f534a) return null;
  const jsonLength = header.getUint32(12, true);
  const binaryHeader = 20 + jsonLength;
  const binaryStart = binaryHeader + 8;
  if (jsonLength % 4 || binaryStart > buffer.byteLength) return null;
  const binaryLength = header.getUint32(binaryHeader, true);
  if (header.getUint32(binaryHeader + 4, true) !== 0x004e4942
    || binaryLength !== buffer.byteLength - binaryStart) return null;
  try {
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLength)));
    return { json, binary: buffer.slice(binaryStart) };
  } catch {
    return null;
  }
}

type Reader = { count: number; read: (index: number, into: number[], offset: number) => void };

function accessorReader(gltf: Gltf, index: number): Reader | null {
  const accessor = gltf.json.accessors?.[index];
  const view = gltf.json.bufferViews?.[accessor?.bufferView];
  if (!accessor || !view || accessor.componentType !== 5126 && accessor.componentType !== 5125
    && accessor.componentType !== 5123 && accessor.componentType !== 5121) return null;
  const stride = view.byteStride ?? COMPONENT_BYTES[accessor.componentType] * COMPONENT_COUNT[accessor.type];
  const components = COMPONENT_COUNT[accessor.type];
  const base = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const bytes = new DataView(gltf.binary);
  const little = true;
  return {
    count: accessor.count,
    read: (index, into, offset) => {
      const start = base + index * stride;
      for (let component = 0; component < components; component += 1) {
        into[offset + component] = bytes.getFloat32(start + component * 4, little);
      }
    },
  };
}

function indexReader(gltf: Gltf, index: number): { count: number; at: (position: number) => number } | null {
  const accessor = gltf.json.accessors?.[index];
  const view = gltf.json.bufferViews?.[accessor?.bufferView];
  if (!accessor || !view || accessor.type !== "SCALAR") return null;
  const stride = view.byteStride ?? COMPONENT_BYTES[accessor.componentType];
  const base = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const bytes = new DataView(gltf.binary);
  const little = true;
  const read = (position: number) => {
    const start = base + position * stride;
    if (accessor.componentType === 5125) return bytes.getUint32(start, little);
    if (accessor.componentType === 5123) return bytes.getUint16(start, little);
    return bytes.getUint8(start);
  };
  return { count: accessor.count, at: read };
}

function styleFor(gltf: Gltf, primitive: Record<string, any>, extras: Record<string, any>, osmId: number): number {
  const material = gltf.json.materials?.[primitive.material];
  const name: string = material?.name ?? "";
  if (name === "OSM_Building_Wall") return buildingMaterial(extras.tags ?? {}, osmId);
  return MATERIAL_STYLES[name] ?? (extras.type === "building" ? STONE : PAVING);
}

/** Convert one corpus GLB into the renderer's vertex layout. */
export function parseDetailChunk(buffer: ArrayBuffer, toAtlas: DetailArea["toAtlas"],
    landmarkBuildings: ReadonlySet<number>): Float32Array | null {
  const gltf = parseGlb(buffer);
  if (!gltf || gltf.json.extensionsRequired) return null;
  const nodes = gltf.json.nodes ?? [];
  const meshes = gltf.json.meshes ?? [];
  const position: number[] = [0, 0, 0];
  const normal: number[] = [0, 0, 0];
  const triangles: number[] = [];
  for (const node of nodes) {
    if (node.mesh === undefined) continue;
    const extras: Record<string, any> = node.extras ?? {};
    const osmId = typeof extras.osm_id === "number" ? extras.osm_id : 0;
    if (osmId && landmarkBuildings.has(osmId)) continue; // Authored landmarks keep priority.
    const primitives = meshes[node.mesh]?.primitives ?? [];
    for (const primitive of primitives) {
      const attributes = primitive.attributes ?? {};
      const positions = accessorReader(gltf, attributes.POSITION);
      const normals = attributes.NORMAL === undefined ? null : accessorReader(gltf, attributes.NORMAL);
      if (!positions) continue;
      const material = styleFor(gltf, primitive, extras, osmId);
      const seed = ((osmId || extras.fid || 0) % 7919) / 7919;
      const indices = primitive.indices === undefined ? null : indexReader(gltf, primitive.indices);
      const trianglesCount = indices ? Math.floor(indices.count / 3) : Math.floor(positions.count / 3);
      for (let triangle = 0; triangle < trianglesCount; triangle += 1) {
        for (let corner = 0; corner < 3; corner += 1) {
          const vertex = indices ? indices.at(triangle * 3 + corner) : triangle * 3 + corner;
          positions.read(vertex, position, 0);
          if (normals) normals.read(vertex, normal, 0);
          const [x, y, z] = position;
          const east = toAtlas[0] + toAtlas[1] * x + toAtlas[2] * y + toAtlas[3] * z;
          const south = toAtlas[4] + toAtlas[5] * x + toAtlas[6] * y + toAtlas[7] * z;
          const up = toAtlas[8] + toAtlas[9] * x + toAtlas[10] * y + toAtlas[11] * z;
          triangles.push(east, up, south, normal[0], normal[1], normal[2], material, seed);
        }
      }
    }
  }
  if (!triangles.length) return null;
  return new Float32Array(triangles);
}

/** Chunk bounds in the shader-friendly [west, east, north, south] order. */
export function chunkRect(chunk: DetailChunk): [number, number, number, number] {
  return [chunk[1], chunk[2], chunk[3], chunk[4]];
}

const REVEAL_NDC = .028; // A chunk refines once it spans roughly three percent of the view.
const NEAR_MARGIN = 60;

type Plane = { x: number; y: number; z: number; offset: number };

function frustumPlanes(camera: DetailCamera): Plane[] {
  const [fx, fy] = camera.focal;
  const { right, up, back, shift } = camera;
  const normalise = (x: number, y: number, z: number, offset: number): Plane => {
    const length = Math.hypot(x, y, z) || 1;
    return { x: x / length, y: y / length, z: z / length, offset: offset / length };
  };
  // Inside means local . n + offset <= 0 on every plane.
  return [
    normalise(right[0] / fx + (shift - 1) * back[0], right[1] / fx + (shift - 1) * back[1],
      right[2] / fx + (shift - 1) * back[2], 0),
    normalise(-right[0] / fx - (shift + 1) * back[0], -right[1] / fx - (shift + 1) * back[1],
      -right[2] / fx - (shift + 1) * back[2], 0),
    normalise(up[0] / fy - back[0], up[1] / fy - back[1], up[2] / fy - back[2], 0),
    normalise(-up[0] / fy - back[0], -up[1] / fy - back[1], -up[2] / fy - back[2], 0),
    normalise(back[0], back[1], back[2], NEAR_MARGIN),
  ];
}

export type ChunkChoice = {
  uri: string;
  area: string;
  bytes: number;
  priority: number;
  centre: [number, number];
  rect: [number, number, number, number];
};

/**
 * The chunks the camera should refine, nearest the cursor anchor first, then
 * the view centre, then a leading margin in the zoom direction.
 */
export function selectDetailChunks(index: DetailIndex, camera: DetailCamera,
    anchor: readonly [number, number] | null, centre: readonly [number, number],
    distance: number, limit = 40): ChunkChoice[] {
  const planes = frustumPlanes(camera);
  const [eyeX, eyeY, eyeZ] = camera.eye;
  const choices: ChunkChoice[] = [];
  const reach = Math.min(distance * 2.6, 12500);
  for (const [area, record] of Object.entries(index.areas)) {
    for (const chunk of record.chunks) {
      const [uri, west, east, north, south] = chunk;
      const minUp = chunk[5], maxUp = chunk[6], bytes = chunk[8];
      const midUp = (minUp + maxUp) / 2;
      const midEast = (west + east) / 2, midSouth = (north + south) / 2;
      // Cheap distance rejection before the plane tests.
      const centreGap = Math.hypot(midEast - centre[0], midSouth - centre[1]);
      if (centreGap > reach + 2600) continue;
      const radius = Math.max(24, Math.hypot(east - west, south - north) / 2);
      let visible = true;
      for (const plane of planes) {
        const distanceToPlane = (midEast - eyeX) * plane.x + (midUp - eyeY) * plane.y
          + (midSouth - eyeZ) * plane.z + plane.offset;
        if (distanceToPlane > radius) { visible = false; break; }
      }
      if (!visible) continue;
      const depth = Math.max(20, camera.depthOf([midEast, midUp, midSouth]));
      const projected = (radius * 2) / depth * camera.focal[0];
      if (projected < REVEAL_NDC) continue;
      const anchorGap = anchor ? Math.hypot(midEast - anchor[0], midSouth - anchor[1]) : 0;
      const centreBias = centreGap;
      const priority = anchorGap * .55 + centreBias - (Math.min(projected, .4) * 900);
      choices.push({
        uri, area, bytes, priority,
        centre: [midEast, midSouth],
        rect: [west, east, north, south],
      });
    }
  }
  return choices.sort((left, right) => left.priority - right.priority).slice(0, limit);
}

/** Retire coarse coverage only when every currently visible fine chunk is ready. */
export function coveredDetailAreas(choices: readonly ChunkChoice[], ready: ReadonlySet<string>): ReadonlySet<string> {
  const covered = new Set<string>();
  const missing = new Set<string>();
  for (const { area, uri } of choices) {
    if (ready.has(uri)) covered.add(area);
    else missing.add(area);
  }
  for (const area of missing) covered.delete(area);
  return covered;
}

export type DetailStreamStats = {
  requested: number;
  fetched: number;
  failed: number;
  residentChunks: number;
  gpuBytes: number;
  cpuBytes: number;
};

/**
 * The bounded finest-level stream: at most a few live fetches, each abortable,
 * with a byte-capped decoded cache on the CPU side.
 */
export class DetailStream {
  private readonly origin: string;
  private readonly index: DetailIndex;
  private readonly landmarks: ReadonlySet<number>;
  private readonly decoded = new Map<string, Float32Array>();
  private readonly live = new Map<string, { controller: AbortController; bytes: number }>();
  private readonly failures = new Set<string>();
  private requested = new Set<string>();
  private fetched = 0;
  private resident = 0;
  private gpuBytes = 0;
  private cpuBytes = 0;

  constructor(origin: string, index: DetailIndex) {
    this.origin = origin.replace(/\/$/, "");
    this.index = index;
    this.landmarks = new Set(index.landmarkBuildings);
  }

  get areaCount() { return Object.keys(this.index.areas).length; }

  /** Bring a chunk resident, reusing a decoded copy when it is still cached. */
  want(uri: string, limit = 3): Promise<Float32Array | null> | null {
    const cached = this.decoded.get(uri);
    if (cached) {
      this.decoded.delete(uri);
      this.decoded.set(uri, cached);
      return Promise.resolve(cached);
    }
    if (this.live.has(uri) || this.failures.has(uri) || this.live.size >= limit) return null;
    const area = uri.split("/")[1];
    const toAtlas = this.index.areas[area]?.toAtlas;
    if (!toAtlas) return null;
    const controller = new AbortController();
    this.requested.add(uri);
    const entry = { controller, bytes: 0 };
    this.live.set(uri, entry);
    const promise = fetch(`${this.origin}/${uri}`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`atlas detail ${response.status}`);
        return response.arrayBuffer();
      })
      .then((buffer) => {
        entry.bytes = buffer.byteLength;
        const vertices = parseDetailChunk(buffer, toAtlas, this.landmarks);
        if (!vertices) throw new Error("atlas detail geometry unusable");
        this.fetched += 1;
        this.failures.delete(uri);
        this.decoded.set(uri, vertices);
        this.prune();
        return vertices;
      })
      .catch((error) => {
        if (controller.signal.aborted) return null;
        this.failures.add(uri);
        throw error;
      })
      .finally(() => {
        if (this.live.get(uri) === entry) this.live.delete(uri);
      });
    return promise;
  }

  /** Drop queued work that is no longer wanted. */
  settle(wanted: readonly string[]) {
    const keep = new Set(wanted);
    for (const [uri, entry] of this.live) {
      if (!keep.has(uri)) entry.controller.abort();
    }
  }

  /** GPU buffers own their copies, so decoded chunks can be evicted independently. */
  prune(maxBytes = 48_000_000) {
    let bytes = 0;
    for (const vertices of this.decoded.values()) bytes += vertices.byteLength;
    for (const [uri, vertices] of this.decoded) {
      if (bytes <= maxBytes) break;
      bytes -= vertices.byteLength;
      this.decoded.delete(uri);
    }
    this.cpuBytes = bytes;
  }

  trackGpu(bytes: number, chunks: number) {
    this.gpuBytes = bytes;
    this.resident = chunks;
  }

  get cached() { return this.decoded.size; }

  stats(): DetailStreamStats {
    return {
      requested: this.requested.size,
      fetched: this.fetched,
      failed: this.failures.size,
      residentChunks: this.resident,
      gpuBytes: this.gpuBytes,
      cpuBytes: this.cpuBytes,
    };
  }
}

export const DETAIL_LIMITS = {
  liveFetches: 3,
  gpuBytes: 96_000_000,
  cpuBytes: 48_000_000,
  residentChunks: 96,
  initialChunks: 8,
};
