import { CITY_DETAIL_DISTANCE, CITY_EDGE_MARGIN, CITY_MAP_BOUNDS, CITY_MIN_ZOOM, CITY_OVERVIEW, cityDetailOpacity, cityOverviewCenter, clampCityPoint } from "./atlas-city";
import neighborhoods from "../../content/atlas-neighborhoods.json" with { type: "json" };
import { riverLandmarks } from "../content/river-landmarks";
import { riverSeasonThemes } from "../content/atlas-seasons";
import type { RiverSeasonTheme, ChicagoSeason as RiverSeason } from "../content/atlas-seasons";
import seasonalGeometry from "../../content/atlas-seasonal-geometry.json" with { type: "json" };
import type { OrbitView } from "@/content/willis-tower";
import type { getRiverEnvironment } from "./atlas-river-environment";
import { ENTITY_CAST, ENTITY_STRIDE, type EntityEngine } from "./atlas-entities";

type RiverEnvironment = ReturnType<typeof getRiverEnvironment> & { theme?: RiverSeasonTheme };

type Vec = readonly [number, number, number];
export type RiverPan = readonly [east: number, south: number];
export type RiverGuide = { point: RiverPan; progress: number; orbitOrigin?: OrbitView };
export const RIVER_CENTER: RiverPan = [0, 0];

export const RIVER_WILLIS = riverLandmarks.willis.target;
export const RIVER_MARINA = riverLandmarks.marina.target;
const [westPatch, southPatch] = neighborhoods.map(({ bounds }) => bounds);

function smoothstep(from: number, to: number, value: number) {
	const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
	return t * t * (3 - 2 * t);
}

export function riverCamera(view: OrbitView, target: Vec, aspect: number, pan: RiverPan = RIVER_CENTER, guide?: RiverGuide) {
	const willis = target === RIVER_WILLIS;
	const ride = Math.min(1, Math.max(0, guide?.progress ?? 0));
	const eased = ride * ride * (3 - 2 * ride);
	// A stable diagonal view emphasizes the buildings and keeps both subway legs in context.
	const yaw = guide?.orbitOrigin ? view.yaw - guide.orbitOrigin.yaw : 0;
	const pitch = guide?.orbitOrigin ? (view.pitch - guide.orbitOrigin.pitch) * .85 : 0;
	const focusX = target[0] * (1 - eased) + (guide?.point[0] ?? target[0]) * eased;
	const focusZ = target[2] * (1 - eased) + (guide?.point[1] ?? target[2]) * eased;
	const panWeight = guide?.orbitOrigin ? 1 : 1 - eased;
	let x = focusX + pan[0] * panWeight, z = focusZ + pan[1] * panWeight;
	const regional = smoothstep(.48, .055, view.zoom);
	const outside = smoothstep(0, 1900, Math.max(-3900 - x, x - 1500, -1500 - z, z - 5400));
	const cityFraming = smoothstep(.24, CITY_MIN_ZOOM, view.zoom);
	if (cityFraming > 0) {
		const overviewCenter = cityOverviewCenter();
		x += (overviewCenter[0] - x) * cityFraming;
		z += (overviewCenter[1] - z) * cityFraming;
	}
	const heading = ((view.yaw + (willis ? 28 : 115)) * (1 - eased) + (yaw - 33) * eased) * Math.PI / 180;
	const localTilt = (view.pitch * .85 - (willis ? 6 : 17)) * (1 - eased) + (56 + pitch) * eased;
	const neighborhoodTilt = (1 - outside) * localTilt + outside * Math.max(localTilt, 41 + view.pitch * .42);
	const tilt = Math.min(89, neighborhoodTilt + (89 - neighborhoodTilt) * regional) * Math.PI / 180;
	const cosTilt = Math.cos(tilt);
	const rideZoom = guide?.orbitOrigin ? view.zoom : 1;
	const localDistance = (((willis ? 740 : 230) / view.zoom) * (1 - eased) + 465 * eased / rideZoom) * Math.max(1, .72 / aspect);
	const [west, east, north, south] = CITY_MAP_BOUNDS;
	const c = Math.abs(Math.cos(heading)), s = Math.abs(Math.sin(heading));
	const fit = Math.max(((east - west) * c + (south - north) * s) / aspect,
		((east - west) * s + (south - north) * c) / .80) * 1.13;
	const distance = localDistance * (1 - cityFraming) + fit * (CITY_MIN_ZOOM / view.zoom) * cityFraming;
	const lowFocus = Math.max(regional, outside);
	const focusY = (target[1] * (1 - eased) + 36 * eased) * (1 - lowFocus) + 6 * lowFocus;
	const back: Vec = [Math.sin(heading) * cosTilt, Math.sin(tilt), Math.cos(heading) * cosTilt];
	const right: Vec = [Math.cos(heading), 0, -Math.sin(heading)];
	const up: Vec = [back[1] * right[2], cosTilt, -back[1] * right[0]];
	const eye: Vec = [x + back[0] * distance, focusY + back[1] * distance, z + back[2] * distance];
	const scale = .50;
	const shift = aspect > 1.6 ? -.27 * (1 - regional) : 0;
	const focal = [aspect * scale, scale] as const;
	const depthOf = (point: Vec) => -(point[0] - eye[0]) * back[0] - (point[1] - eye[1]) * back[1] - (point[2] - eye[2]) * back[2];
	const project = (point: Vec) => {
		const x = point[0] - eye[0], y = point[1] - eye[1], z = point[2] - eye[2];
		const depth = depthOf(point);
		return [
			.5 + .5 * ((x * right[0] + y * right[1] + z * right[2]) / (focal[0] * depth) + shift),
			.5 - .5 * (x * up[0] + y * up[1] + z * up[2]) / (focal[1] * depth),
		];
	};
	return { eye, right, up, back, focal, shift, project, depthOf, distance, focusX, focusZ, center: [x, z] as RiverPan };
}

export function moveRiverPan(view: OrbitView, target: Vec, pan: RiverPan, rightMetres: number, forwardMetres: number, guide?: RiverGuide): RiverPan {
	const { right, focusX, focusZ } = riverCamera(view, target, 1, RIVER_CENTER, guide);
	const x = focusX + pan[0] + right[0] * rightMetres + right[2] * forwardMetres;
	const z = focusZ + pan[1] + right[2] * rightMetres - right[0] * forwardMetres;
	const [east, south] = clampCityPoint(x, z);
	return [east - focusX, south - focusZ];
}

export function riverEntryZoom(elapsed: number): number {
	const progress = Math.min(1, Math.max(0, elapsed / 950));
	return .76 + .24 * (1 - (1 - progress) ** 3);
}

const cameraUniforms = `
uniform vec3 uEye, uRight, uUp, uBack;
uniform vec2 uFocal;
uniform float uShift;
`;

const overlayVertex = `
attribute vec3 aPosition;
attribute vec4 aColor;
uniform vec3 uEye, uRight, uUp, uBack;
uniform vec2 uFocal, uClip;
uniform float uShift;
varying vec4 vColor;
void main() {
  vec3 local = aPosition-uEye;
  float depth = -dot(local,uBack);
  gl_Position = vec4(dot(local,uRight)/uFocal.x+uShift*depth,dot(local,uUp)/uFocal.y,uClip.x*depth-uClip.y,depth);
  vColor = aColor;
}`;

const overlayFragment = `precision mediump float; varying vec4 vColor; void main() { gl_FragColor = vColor; }`;

const sky = `
uniform vec3 uSun, uMoon;
uniform vec2 uCloudDrift;
uniform float uDay, uTwilight, uClouds, uStorm, uMoonRadius, uSunRadius, uMapScale;
uniform vec3 uZenithDay, uZenithNight, uHorizonDay, uHorizonNight;
uniform vec3 uGroundDay, uGroundNight, uLandDay, uLandNight, uLakeDay, uLakeNight;
uniform vec3 uWaterDay, uWaterNight, uAirDay, uAirNight;
float hash(vec2 p) {
	vec3 f = fract(vec3(p.xyx)*.1031);
	f += dot(f, f.yzx+33.33);
	return fract((f.x+f.y)*f.z);
}
float noise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f*f*(3.0-2.0*f);
	return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
}
vec3 atmosphere(vec3 ray) {
	float h = clamp(ray.y,0.0,1.0);
	float toSun = max(dot(ray,uSun),0.0);
	vec3 zenith = mix(uZenithNight,uZenithDay,uDay)+uTwilight*vec3(.038,.064,.132);
	vec3 horizon = mix(uHorizonNight,uHorizonDay,uDay)+uTwilight*vec3(.12,.12,.146);
	vec3 color = mix(horizon,zenith,pow(h,.50));
	color += uTwilight * pow(1.0-h,5.0) * mix(vec3(.11,.09,.11),vec3(.56,.30,.15),pow(toSun,3.0));
	color += (.04 + .12*uTwilight) * pow(toSun,24.0) * (1.0-uClouds*.7);
	float sun = 1.0-smoothstep(uSunRadius*.9,uSunRadius*1.12,length(ray-uSun));
	color += vec3(1.0,.88,.64)*sun*step(0.0,uSun.y)*(1.0-uClouds*.88);
	float lunar = length(ray-uMoon)/uMoonRadius;
	if (lunar < 1.04 && uMoon.y > 0.0) {
		vec3 offset = (ray-uMoon*dot(ray,uMoon))/uMoonRadius;
		vec3 lunarNormal = offset-uMoon*sqrt(max(0.0,1.0-dot(offset,offset)));
		float light = smoothstep(-.025,.07,dot(lunarNormal,uSun));
		color = mix(color,vec3(.83,.87,.91),light*(1.0-smoothstep(.91,1.04,lunar))*(1.0-uClouds*.94));
	}
	if (uClouds > .12 && ray.y > -.13) {
		vec2 p = ray.xz/(.21+h)*vec2(2.7,4.25)+uCloudDrift;
		float large = noise(p);
		float field = .65*large + .25*noise(p*2.07) + .1*noise(p*4.27);
		float bank = smoothstep(.43,.89,uClouds);
		float opacity = mix(smoothstep(.48,.71,field),.48+.20*field,bank);
		float crest = smoothstep(.35,.79,field+.12*noise(p+vec2(.23,.16)));
		vec3 shade = mix(vec3(.12,.17,.25),vec3(.58,.67,.75),uDay);
		vec3 highlight = mix(vec3(.25,.29,.38),vec3(.94,.93,.89),uDay);
		vec3 sheet = mix(vec3(.083,.105,.15),vec3(.48,.55,.63),uDay);
		vec3 cloud = mix(mix(shade,highlight,crest),sheet+large*.13,bank);
		cloud *= 1.0-uStorm*(.32+.25*(1.0-large));
		cloud += uTwilight*pow(toSun,3.0)*vec3(.25,.092,.039)*(1.0-bank);
		float horizonFade = smoothstep(.004,.075,h);
		float overcastFade = smoothstep(-.13,.046,ray.y);
		color = mix(color,cloud,opacity*mix(horizonFade,overcastFade,bank));
	}
	return color;
}
vec3 backdrop(vec3 ray, vec3 eye, float reflection) {
	vec3 color = atmosphere(ray);
	if (reflection < .5 && ray.y < -.0001) {
		float distanceToGround = (-8.0-eye.y)/ray.y;
		vec3 distantGround = mix(uGroundNight,uGroundDay,uDay);
		color = mix(distantGround,color,smoothstep(0.0,3600.0,distanceToGround));
		vec2 position = eye.xz + ray.xz*distanceToGround;
		// A soft horizon carries the land and lake tones beyond the detailed geography.
		float coast = mix(-7200.0,19900.0,smoothstep(-24000.0,34300.0,position.y));
		vec3 land = mix(uLandNight,uLandDay,uDay);
		vec3 lake = mix(uLakeNight,uLakeDay,uDay);
		vec3 surroundings = mix(land,lake,smoothstep(coast-2000.0,coast+2200.0,position.x));
		color = mix(color,surroundings,smoothstep(1.5,5.0,uMapScale)*smoothstep(.04,.31,-ray.y));
	}
	return color;
}
`;

const skyVertex = `
attribute vec2 aPosition;
varying vec2 vScreen;
void main() {
	vScreen = aPosition;
	gl_Position = vec4(aPosition,1.0,1.0);
}
`;

const skyFragment = `
precision highp float;
varying vec2 vScreen;
uniform float uReflection;
${cameraUniforms}
${sky}
void main() {
	vec3 ray = normalize(uRight*(vScreen.x-uShift)*uFocal.x+uUp*vScreen.y*uFocal.y-uBack);
	if (uReflection > .5) ray.y = -ray.y;
	gl_FragColor = vec4(backdrop(ray,uEye,uReflection),1.0);
}
`;

const shadowSpace = `
uniform vec3 uLightRight, uLightUp;
vec3 shadowSpace(vec3 position, vec3 sunDirection) {
	return vec3(dot(position,uLightRight)/2200.0+.5,
		dot(position,uLightUp)/2200.0+.5,.5-dot(position,sunDirection)/4500.0);
}
`;

const shadowVertex = `
attribute vec3 aPosition;
attribute vec2 aStyle;
uniform vec3 uSun;
varying float vMaterial, vDepth;
${shadowSpace}
void main() {
	vec3 point = shadowSpace(aPosition,uSun);
	gl_Position = vec4(point*2.0-1.0,1.0);
	vDepth = point.z;
	vMaterial = aStyle.x;
}
`;

const shadowFragment = `
precision highp float;
varying float vMaterial, vDepth;
uniform float uLeaf;
void main() {
	if (vMaterial == 4.0 || vMaterial == 8.0 || vMaterial == 9.0 ||
		(vMaterial >= 23.0 && vMaterial <= 25.0) || (vMaterial == 5.0 && uLeaf < .2)) discard;
	vec3 encoded = fract(vDepth*vec3(1.0,255.0,65025.0));
	encoded -= vec3(encoded.yz/255.0,0.0);
	gl_FragColor = vec4(encoded,1.0);
}
`;

const worldVertex = `
attribute vec3 aPosition, aNormal;
attribute vec2 aStyle;
varying vec3 vPosition, vNormal;
varying vec2 vStyle;
uniform float uReflection, uCityLayer, uEntity;
uniform vec2 uClip;
${cameraUniforms}
void main() {
		vec3 point = aPosition;
		if (uReflection > .5) point.y = -10.0-point.y;
		vec3 local = point-uEye;
		float depth = -dot(local,uBack);
		float surfaceOffset = uCityLayer > .5 && (aStyle.x == 4.0 || aStyle.x == 5.0 || aStyle.x == 23.0) ? .0000013*depth : 0.0;
		gl_Position = vec4(dot(local,uRight)/uFocal.x+uShift*depth,dot(local,uUp)/uFocal.y,uClip.x*depth-uClip.y-surfaceOffset,depth);
		vPosition = aPosition;
		vNormal = aNormal;
		vStyle = aStyle;
}
`;

// The living entities ride the world shader: their static family buffer carries
// the part hinge beside each vertex, and one palette of instance transforms moves
// the whole cast in a single draw call per family.
const worldVertexFor = (cast: number, slots: number, parts: number) => `
attribute vec3 aPosition, aNormal;
attribute vec2 aStyle;
attribute vec3 aPivot;
attribute vec2 aSlot;
varying vec3 vPosition, vNormal;
varying vec2 vStyle;
uniform float uReflection, uCityLayer, uEntity;
uniform vec2 uClip;
${cameraUniforms}
// One turn and one lift per instance seat, and one hinge per part of that seat.
uniform vec4 uBody[${cast}];
uniform vec4 uLift[${cast}];
uniform vec2 uAngles[${slots}];
const float PART_COUNT = ${parts}.0;
void main() {
vec3 point = aPosition;
vec3 normal = aNormal;
vec2 style = aStyle;
if (uEntity > .5) {
float slot = aSlot.x;
float part = mod(slot, PART_COUNT);
float seat = (slot - part) / PART_COUNT;
vec2 angle = uAngles[int(slot)];
float cosine = angle.x, sine = angle.y;
vec3 hingePoint = aPosition - aPivot;
vec3 hingeNormal = aNormal;
if (aSlot.y < .5) {
hingePoint = vec3(hingePoint.x, hingePoint.y * cosine - hingePoint.z * sine, hingePoint.y * sine + hingePoint.z * cosine);
hingeNormal = vec3(hingeNormal.x, hingeNormal.y * cosine - hingeNormal.z * sine, hingeNormal.y * sine + hingeNormal.z * cosine);
} else if (aSlot.y < 1.5) {
hingePoint = vec3(hingePoint.x * cosine + hingePoint.z * sine, hingePoint.y, -hingePoint.x * sine + hingePoint.z * cosine);
hingeNormal = vec3(hingeNormal.x * cosine + hingeNormal.z * sine, hingeNormal.y, -hingeNormal.x * sine + hingeNormal.z * cosine);
} else if (aSlot.y < 2.5) {
hingePoint = vec3(hingePoint.x * cosine - hingePoint.y * sine, hingePoint.x * sine + hingePoint.y * cosine, hingePoint.z);
hingeNormal = vec3(hingeNormal.x * cosine - hingeNormal.y * sine, hingeNormal.x * sine + hingeNormal.y * cosine, hingeNormal.z);
}
vec4 body = uBody[int(seat)];
vec4 lift = uLift[int(seat)];
		// A world scale stretches the hinge about the model centre, so the pivot rides out with the vertex.
		hingePoint = (hingePoint + aPivot) * lift.y;
// The bank and the heading are both turns about the vertical, so their composite
// is the one rotation the pose already folded together.
point = vec3(hingePoint.x * body.x + hingePoint.z * body.y + body.z, hingePoint.y + lift.x, -hingePoint.x * body.y + hingePoint.z * body.x + body.w);
normal = vec3(hingeNormal.x * body.x + hingeNormal.z * body.y, hingeNormal.y, -hingeNormal.x * body.y + hingeNormal.z * body.x);
// The distance fade rides in the material fraction, exactly as the CPU path packs
// it, so the haze dissolve reads the same either way.
style = vec2(aStyle.x + lift.z, aStyle.y);
}
if (uReflection > .5) point.y = -10.0-point.y;
vec3 local = point-uEye;
float depth = -dot(local,uBack);
float surfaceOffset = uCityLayer > .5 && (style.x == 4.0 || style.x == 5.0 || style.x == 23.0) ? .0000013*depth : 0.0;
gl_Position = vec4(dot(local,uRight)/uFocal.x+uShift*depth,dot(local,uUp)/uFocal.y,uClip.x*depth-uClip.y-surfaceOffset,depth);
vPosition = point;
vNormal = normal;
vStyle = style;
}
`;

const worldFragment = (derivatives: boolean) => `
${derivatives ? "#extension GL_OES_standard_derivatives : enable" : ""}
precision highp float;
varying vec3 vPosition, vNormal;
varying vec2 vStyle;
uniform vec3 uEye, uMastLow, uMastHigh;
uniform vec2 uResolution;
uniform float uReflection, uNight, uVisibility, uWind, uTime, uWet, uSnow, uLeaf, uAutumn;
uniform float uDetailAlpha, uCityLayer, uBaseVisible, uSeasonStart, uSeasonEnd;
uniform vec3 uFoliageSpring, uFoliageSummer, uFoliageAutumn, uBlossom;
uniform float uBloom;
uniform vec4 uDowntownBounds, uWestBounds, uSouthBounds, uCityBounds;
uniform vec2 uCoverage;
uniform vec4 uCountyBounds, uCountyParentBounds;
uniform float uCountyOpacity, uCountyParentOpacity;
uniform sampler2D uMirror, uShadow, uCountyImage, uCountyParentImage;
uniform vec2 uWindDirection;
${sky}
${shadowSpace}
float seasonThreshold(vec2 fragment) {
	vec2 cell = mod(floor(fragment), 4.0);
	float low = mod(2.0 * mod(cell.x, 2.0) + 3.0 * mod(cell.y, 2.0), 4.0);
	vec2 highCell = floor(cell / 2.0);
	float high = mod(2.0 * highCell.x + 3.0 * highCell.y, 4.0);
	return (low * 4.0 + high + .5) / 16.0;
}
float inset(vec2 p, vec4 bounds) {
	return min(min(p.x-bounds.x,bounds.y-p.x),min(p.y-bounds.z,bounds.w-p.y));
}
vec3 coveredColor(vec3 color, float mat) {
	bool ground = mat == 4.0 || mat == 8.0 || mat == 9.0 || (mat >= 23.0 && mat <= 25.0);
	bool onBase = uCityLayer < .5 && uBaseVisible > .5;
	if ((uCityLayer > 1.5 && !ground) || (onBase && !ground)) return color;
	vec2 p = vPosition.xz;
	if (ground && uCountyParentOpacity > 0.0 && uReflection < .5) {
		vec2 parentUv = vec2((p.x-uCountyParentBounds.x)/(uCountyParentBounds.y-uCountyParentBounds.x),
			(p.y-uCountyParentBounds.z)/(uCountyParentBounds.w-uCountyParentBounds.z));
		if (parentUv.x >= 0.0 && parentUv.x <= 1.0 && parentUv.y >= 0.0 && parentUv.y <= 1.0) {
			vec4 parentSample = texture2D(uCountyParentImage,parentUv);
			vec3 nightColor = parentSample.rgb*vec3(.17,.22,.33)+vec3(.018,.023,.036);
			color = mix(color, mix(parentSample.rgb,nightColor,uNight), uCountyParentOpacity*parentSample.a);
		}
	}
	if (ground && uCountyOpacity > 0.0 && uReflection < .5) {
		vec2 tileUv = vec2((p.x-uCountyBounds.x)/(uCountyBounds.y-uCountyBounds.x),
			(p.y-uCountyBounds.z)/(uCountyBounds.w-uCountyBounds.z));
		if (tileUv.x >= 0.0 && tileUv.x <= 1.0 && tileUv.y >= 0.0 && tileUv.y <= 1.0) {
			float tileEdge = min(min(tileUv.x,1.0-tileUv.x),min(tileUv.y,1.0-tileUv.y));
			float tileBlend = smoothstep(0.0,0.035,tileEdge);
			vec4 tileSample = texture2D(uCountyImage,tileUv);
			vec3 nightColor = tileSample.rgb*vec3(.17,.22,.33)+vec3(.018,.023,.036);
			color = mix(color, mix(tileSample.rgb,nightColor,uNight), uCountyOpacity*tileBlend*tileSample.a);
		}
	}
	float edge = uCityLayer > .5 ? inset(p,uCityBounds) : max(inset(p,uDowntownBounds),
		max(inset(p,uWestBounds)-530.0*(1.0-uCoverage.x),inset(p,uSouthBounds)-530.0*(1.0-uCoverage.y)));
	float cityFeather = mix(${CITY_EDGE_MARGIN.toFixed(1)},4900.0,smoothstep(2.0,14.0,uMapScale));
	float coverage = smoothstep(0.0,uCityLayer > .5 ? cityFeather : 350.0,edge);
	if (coverage >= 1.0) return color;
	// Reveal the city terrain already painted underneath the local mesh.
	if (onBase) {
		if (hash(floor(gl_FragCoord.xy)) > coverage) discard;
		return color;
	}
	vec3 position = vPosition;
	if (uReflection > .5) position.y = -10.0-position.y;
	vec3 ray = normalize(position-uEye);
	if (uReflection > .5) ray.y = -ray.y;
	return mix(backdrop(ray,uEye,uReflection),color,coverage);
}
float sunshine(vec3 position, vec3 normal, float direct) {
	if (uSun.y < .04 || direct < .035) return 0.0;
	vec3 samplePoint = shadowSpace(position+normal*1.75,uSun);
	if (samplePoint.x < .002 || samplePoint.x > .998 || samplePoint.y < .002 || samplePoint.y > .998) return direct;
	float shade = 0.0;
	for (int x = 0; x <= 1; x++) {
		for (int y = 0; y <= 1; y++) {
			vec2 offset = (vec2(float(x), float(y))-.5)/1024.0;
			vec3 packedDepth = texture2D(uShadow,samplePoint.xy+offset).rgb;
			shade += step(samplePoint.z-.00037,dot(packedDepth,vec3(1.0,1.0/255.0,1.0/65025.0)));
		}
	}
	return direct*(.20+.20*shade);
}
float detailAt(vec2 grid, float range) {
	float distanceFade = 1.0-smoothstep(380.0,1120.0,range);
	${derivatives ? "return distanceFade*(1.0-smoothstep(.24,.69,max(fwidth(grid.x),fwidth(grid.y))));" : "return distanceFade;"}
}
float paneMask(vec2 grid, vec2 margin) {
	vec2 f = fract(grid);
	vec2 edge = min(f,1.0-f);
	vec2 soft = ${derivatives ? "clamp(fwidth(grid)*.61,vec2(.016),vec2(.28))" : "vec2(.052)"};
	vec2 pane = smoothstep(margin-soft,margin+soft,edge);
	return pane.x*pane.y;
}
void facade(float mat, float seed, vec3 normal, vec3 eyeRay, float range, out vec3 surface, out vec3 emit) {
	float along = mix(vPosition.x,vPosition.z,abs(normal.x));
	float masonry = float(mat == 18.0 || (mat == 2.0 && seed < .32));
	float stone = float(mat == 2.0 || mat == 16.0 || mat == 18.0 || mat == 20.0);
	float columns = mix(2.70+seed*1.22,4.0+seed*1.45,stone);
	float storeys = mix(3.42+seed*.86,3.93+seed*1.26,stone);
	vec2 grid = vec2(along/columns,(vPosition.y+6.0)/storeys)+vec2(seed*13.0,0.0);
	vec2 margin = mix(vec2(.085,.105),mix(vec2(.24,.20),vec2(.29,.24),masonry),stone);
	vec3 frame = mix(vec3(.17,.24,.29),vec3(.34,.43,.48),seed);
	vec3 glass = mix(vec3(.172,.295,.354),vec3(.35,.52,.59),seed);
	if (stone > .5) {
		frame = mix(vec3(.57,.49,.39),vec3(.80,.74,.63),seed);
		if (masonry > .5) frame = mix(vec3(.42,.235,.167),vec3(.63,.38,.27),seed);
		glass = vec3(.18,.253,.285);
	}
	if (mat == 3.0 || mat == 17.0) { frame = vec3(.14,.18,.207); glass = vec3(.19,.265,.31); }
	if (mat == 19.0) { frame = vec3(.31,.43,.43); glass = vec3(.19,.44,.49); }
	if (mat == 20.0) frame = mix(vec3(.17,.27,.24),vec3(.78,.74,.64),smoothstep(3.0,5.0,vPosition.y));
	if (mat == 21.0) { frame = vec3(.65,.40,.34); glass = vec3(.26,.49,.62); }
	if (mat == 14.0) {
		grid = vec2((abs(normal.x) > .5 ? vPosition.z-622.81 : vPosition.x+316.73)/3.81,(vPosition.y+6.0)/4.019);
		margin = vec2(.04,.085);
		frame = vec3(.061,.078,.089);
		glass = vec3(.125,.191,.235);
	}
	if (mat == 13.0) {
		grid = vec2(along/3.8,(vPosition.y+6.0)/2.8);
		margin = vec2(.071,.19);
		frame = vec3(.18,.23,.24);
		glass = vec3(.19,.29,.35);
	}

	float detail = detailAt(grid,range);
	float average = mix(.77,.29,stone);
	float glazing = mix(average,paneMask(grid,margin),detail);
	float facing = max(0.0,-dot(eyeRay,normal));
	float skyReflection = pow(1.0-facing,2.0);
	vec3 reflected = mix(uZenithNight,uZenithDay,uDay)+vec3(.11,.17,.25)*uTwilight;
	glass = mix(glass,reflected,skyReflection*(.25+.39*(1.0-stone)));
	glass *= .88+.17*smoothstep(6.0,160.0,vPosition.y);
	surface = mix(frame,glass,glazing);

	if (stone > .5 && detail > .01) {
		float course = fract(grid.y);
		float belt = 1.0-smoothstep(.025,.10,min(course,1.0-course));
		surface *= 1.0-belt*.13*detail;
		if (masonry > .5 && range < 365.0) {
			vec2 brick = vec2(along/1.18,vPosition.y/.46);
			brick.x += mod(floor(brick.y),2.0)*.5;
			float brickDetail = detailAt(brick,range)*(1.0-smoothstep(175.0,365.0,range));
			surface += (1.0-glazing)*brickDetail*(.11*paneMask(brick,vec2(.06))-.07);
		}
	}
	vec2 rooms = floor(grid);
	vec2 office = floor((rooms+vec2(seed*4.0,0.0))/vec2(3.0+floor(seed*2.0),1.0));
	float occupied = step(.69+stone*.10,hash(office+seed*17.0));
	float shade = hash(office+seed*62.0);
	vec3 lamp = mix(vec3(.99,.56,.26),vec3(.65,.78,.91),smoothstep(.44,.96,shade));
	float glow = glazing*occupied*detail*.54;
	emit = lamp*uNight*(glow+.033*(1.0-detail)*(1.0-stone));
}

float streetLamp(vec2 position, float bridge) {
	vec2 spacing = mix(vec2(38.0,31.0),vec2(19.0,27.0),bridge);
	vec2 cell = (fract((position+vec2(4.0,11.0))/spacing)-.5)*spacing;
	float pool = 1.0-smoothstep(.6,mix(8.0,6.1,bridge),length(cell));
	return pool*pool;
}

void main() {
	if (uDetailAlpha < 1.0 && hash(floor(gl_FragCoord.xy)) > uDetailAlpha) discard;
	// Flat material codes can interpolate a few ULPs below an integer at edges.
	float mat = floor(vStyle.x + .0001), seed = vStyle.y;
	float fade = max(0.0, vStyle.x - mat);
	if (mat == 22.0) {
		gl_FragColor = vec4(mix(vec3(.245,.30,.34),vec3(.87,.90,.89),seed),1.0);
		return;
	}
	vec3 eyeRay = normalize(vPosition-uEye);
	float range = length(vPosition-uEye);
	vec3 normal = normalize(vNormal);
	float nightFill = 1.0-uDay;
	vec3 ambient = mix(uAirNight,uAirDay,uDay)*(.82+.30*nightFill)
		+ uTwilight*vec3(.046,.065,.11) + vec3(.05,.06,.095)*nightFill;
	ambient *= 1.0-uStorm*.12;
	float lit = max(dot(normal,uSun),0.0)*uDay*(1.0-uClouds*.79);
	vec3 surface = vec3(.35,.36,.36);
	vec3 emit = vec3(0);
	float fogRange = mix(220.0,4930.0,uVisibility);
	float fog = 1.0-exp(-max(0.0,range-85.0)/(fogRange*uMapScale));
	vec3 air = mix(uAirNight,mix(uAirDay*.88,uAirDay,uVisibility),uDay);
	air += uTwilight*vec3(.17,.16,.20);
	air *= 1.0-uStorm*.33;
	float haze = fog*mix(.72,.58,uVisibility);
	// Aerial contrast returns continuously as the camera comes down through the city layers.
	float aerial = uBaseVisible*smoothstep(2.0,14.0,uMapScale);
	haze = mix(haze,.88,aerial*mix(.22,.52,smoothstep(.75,1.75,range/(uMapScale*1550.0))));
	if (mat == 4.0) {
		if (uReflection > .5) discard;
		if (uMapScale > 3.8 || (uCityLayer > .5 && range > 2200.0)) {
			vec3 lake = mix(uLakeNight,uLakeDay,uDay);
			gl_FragColor = vec4(coveredColor(mix(lake,air,haze*.61),mat),1.0);
			return;
		}
		vec2 p = vPosition.xz;
		float wave = sin(dot(p,uWindDirection)*.29+uTime*(.75+uWind*.8))*.55
			+ sin(p.y*.47-p.x*.12-uTime*.83)*.31;
		float small = sin(p.x*.97+p.y*.46-uTime*1.32)*.14;
		float ripples = 0.0;
		if (uWet > .0 && range < 590.0) {
			vec2 cell = p*.94;
			vec2 id = floor(cell);
			vec2 origin = vec2(hash(id+.72),hash(id+2.12))*.5+.25;
			float age = fract(uTime*(.68+uStorm*.50)+hash(id));
			float ring = length(fract(cell)-origin)-age*.48;
			ripples = (1.0-smoothstep(.018,.092,abs(ring)))*(1.0-age)*
				(1.0-smoothstep(237.0,590.0,range))*uWet*step(.46,hash(id+8.25));
		}
		vec2 uv = gl_FragCoord.xy/uResolution+
			vec2((wave+small)*.008,wave*.003+sign(wave)*ripples*.0017)*(1.0+uWind);
		vec3 reflected = texture2D(uMirror,clamp(uv,0.002,.998)).rgb;
		float grazing = pow(1.0-abs(eyeRay.y),2.0);
		vec3 water = mix(uWaterNight,uWaterDay,uDay*(1.0-uClouds*.34));
		water += vec3(.09,.15,.17)*(wave*.16+small*.08+ripples*.17);
		float broken = .64+.36*smoothstep(-.42,.31,wave+small);
		water = mix(water,reflected,clamp((.26+.59*grazing+.14*uWet)*broken,0.0,.92));
		float sunTrail = pow(max(0.0,dot(reflect(eyeRay,vec3(wave*.045,1.0,small*.04)),uSun)),76.0);
		water += vec3(.31,.23,.12)*sunTrail*uDay*(1.0-uClouds)*broken;
		gl_FragColor = vec4(coveredColor(mix(water,air,haze),mat),1.0);
		return;
	}
	if (mat == 8.0 && uReflection > .5) discard;
	float street = float(mat == 7.0 || mat == 9.0 || mat == 23.0 || mat == 24.0);
	float roof = float(mat == 0.0 || mat == 26.0);
	if (mat == 0.0) {
		vec3 gravel = mix(vec3(.32,.344,.363),vec3(.53,.495,.426),smoothstep(.09,.81,seed));
		vec3 membrane = mix(vec3(.33,.389,.42),vec3(.52,.54,.51),seed);
		surface = mix(gravel,membrane,step(.64,seed));
		if (range < 770.0) {
			float detail = 1.0-smoothstep(270.0,770.0,range);
			vec2 roofPosition = vPosition.xz;
			float patch = noise(roofPosition*.12+seed*21.0);
			float grit = noise(roofPosition*.57);
			vec2 sheet = fract(roofPosition/vec2(6.4,9.1)+seed);
			float seam = 1.0-smoothstep(.017,.065,min(sheet.x,sheet.y));
			surface *= .89+detail*(.27*patch+.085*grit-.105*seam*step(.63,seed));
		}
	}
	if (mat == 26.0) surface = mix(vec3(.48,.48,.456),vec3(.67,.633,.558),seed)*mix(.78,1.0,normal.y);
	if (mat == 8.0) surface = vec3(.44,.423,.381);
	if (mat == 25.0) surface = mix(vec3(.64,.627,.54),vec3(.83,.807,.718),smoothstep(.42,1.0,seed));
	if (street > .5) {
		if (mat == 7.0) surface = vec3(.28,.29,.29);
		if (mat == 9.0) surface = vec3(.49,.458,.402);
		if (mat == 23.0) {
			surface = mix(vec3(.195,.216,.232),vec3(.355,.36,.347),smoothstep(.18,1.0,seed));
			if (uCityLayer > .5) surface = mix(surface,vec3(.07,.095,.105),smoothstep(2.0,6.0,uMapScale));
		}
		if (mat == 24.0) {
			float slab = fract((vPosition.x+vPosition.z)*.54);
			float joint = 1.0-smoothstep(.02,.09,min(slab,1.0-slab));
			float detail = 1.0-smoothstep(180.0,580.0,range);
			surface = mix(vec3(.53,.5,.444),vec3(.66,.617,.527),seed)*(1.0-joint*.13*detail);
		}
		float pool = streetLamp(vPosition.xz,float(mat == 7.0));
		emit = vec3(1.0,.60,.27)*pool*uNight*(.39+uWet*.56);
		if (uWet > .0) {
			vec2 asphalt = vPosition.xz;
			float patch = noise(asphalt*vec2(.14,.27));
			float puddle = smoothstep(.46,.79,patch);
			float gloss = pow(1.0-abs(eyeRay.y),2.25);
			vec3 sheen = mix(vec3(.12,.144,.189),vec3(.31,.40,.46),uDay);
			emit += sheen*uWet*puddle*(.16+.53*gloss);
		}
	}
	if (roof > .5 && uWet > .0) {
		float damp = noise(vPosition.xz*.19);
		emit += vec3(.12,.154,.174)*uWet*smoothstep(.48,.79,damp)*(.11+.20*uDay);
	}
	if (mat == 10.0) surface = vec3(.71,.65,.55)*(.91+.09*seed);
	if (mat == 11.0) surface = vec3(.25,.245,.24);
	if (mat == 12.0) surface = vec3(.35,.36,.34)*(.83+.25*seed);
	if (mat == 15.0) surface = vec3(.066,.076,.080);
	if (mat == 1.0 || mat == 2.0 || mat == 3.0 || mat == 13.0 || mat == 14.0 || (mat >= 16.0 && mat <= 21.0)) {
		facade(mat,seed,normal,eyeRay,range,surface,emit);
	}

	if (mat == 5.0) {
		vec3 spring = mix(uFoliageSpring*.85,uFoliageSpring*1.14,seed);
		vec3 summer = mix(uFoliageSummer*.82,uFoliageSummer*1.16,seed);
		vec3 fall = mix(uFoliageAutumn*.78,uFoliageAutumn*1.18,seed);
		vec3 growing = mix(summer,spring,uBloom);
		surface = mix(vec3(.36,.32,.28),mix(growing,fall,uAutumn),uLeaf);
		// Keep blossoms coherent per source tree. A position hash per fragment
		// breaks the imported crown into a distracting checkerboard.
		float blossomPatch = step(.70,hash(vec2(seed*7919.0,5.0)));
		surface = mix(surface,uBlossom,uBloom*uLeaf*blossomPatch*.72);
	}
	if (mat == 6.0) {
		surface = vec3(.62,.60,.53);
		emit = mix(uMastLow,uMastHigh,smoothstep(449.0,524.0,vPosition.y))*uNight*.9;
	}
	if (mat == 39.0) surface = vec3(.96,.63,.78);
	if (mat == 40.0) surface = vec3(.31,.57,.25);
	if (mat == 41.0) surface = vec3(.91,.35,.10);
	if (mat == 42.0) surface = vec3(.91,.96,1.0);
	if (mat == 43.0) surface = vec3(.27,.17,.11);
	if (mat == 44.0) surface = vec3(.42,.62,.30);
	// Living entity materials carry their own dye so one draw call covers every
	// part family in a scene.
	if (mat == 27.0) surface = mix(vec3(.23,.26,.32),vec3(.55,.58,.63),seed);
	if (mat == 29.0) surface = mix(vec3(.16,.19,.26),vec3(.50,.39,.31),seed);
	if (mat == 30.0) surface = vec3(.60,.46,.39)*(.92+.16*seed);
	if (mat == 31.0) surface = mix(vec3(.21,.16,.12),vec3(.56,.44,.34),seed);
	if (mat == 33.0) {
		surface = mix(vec3(.79,.81,.86),vec3(1.0),seed)*mix(.62,1.0,uDay);
		emit = vec3(.03,.03,.04);
	}
	if (mat == 34.0) surface = mix(vec3(.73,.73,.70),vec3(.90,.90,.87),seed);
	if (mat == 35.0) surface = vec3(.84,.82,.76);
	if (mat == 36.0) surface = mix(vec3(.85,.83,.77),vec3(.97,.96,.92),seed);
	if (mat == 37.0) surface = mix(vec3(.68,.70,.74),vec3(.92,.93,.95),seed);
	if (mat == 38.0) surface = vec3(.57,.59,.63);
	float snow = uSnow*smoothstep(.40,.98,normal.y)*(mat == 6.0 || mat >= 39.0 ? 0.0 : .82);
	if (snow > .001) {
		float accumulation = roof > .5 || mat == 10.0 || mat == 12.0 ? .96 : mat == 23.0 ? .30 : .56;
		float windScour = .76+.24*noise(vPosition.xz*.067);
		snow *= accumulation*windScour;
	}
	float absorption = mix(.22,.32,smoothstep(.10,.9,normal.y));
	if (mat == 23.0 || mat == 7.0) absorption = .40;
	if (roof > .5 || mat == 24.0 || mat == 25.0) absorption = .19;
	surface = mix(surface*(1.0-uWet*absorption),vec3(.89,.915,.94),snow);
	float lowSun = (1.0-smoothstep(.10,.57,uSun.y))*(1.0-uClouds*.61);
	vec3 sunTint = mix(vec3(1.0,.91,.76),vec3(1.0,.67,.40),lowSun);
	vec3 color = mat >= 39.0 ? surface : surface*(ambient+sunTint*sunshine(vPosition,normal,lit)*.82)+emit;

	vec3 shaded = mat >= 39.0 ? color : coveredColor(mix(color,air,haze),mat);
	// Only the living entities carry a fractional material code, and only they
	// dissolve into the haze beyond their detail distance.
	if (mat >= 39.0) {
		float threshold = seasonThreshold(gl_FragCoord.xy);
		if (threshold < uSeasonStart || threshold >= uSeasonEnd) discard;
	}
	gl_FragColor = vec4(mix(air,shaded,mat < 27.0 || mat >= 39.0 ? 1.0 : fade),1.0);
}
`;

const weatherFragment = `
precision highp float;
varying vec2 vScreen;
uniform vec2 uResolution;
uniform float uPrecip, uTime, uWindAcross, uNight, uStorm;

float particleHash(vec2 p) {
	vec3 h = fract(vec3(p.xyx)*.1031);
	h += dot(h,h.yzx+31.32);
	return fract((h.x+h.y)*h.z);
}

vec3 particle(vec2 point, vec2 spacing, float phase) {
	vec2 p = point/spacing;
	// Offset the columns before the per-drop jitter so no horizontal bands repeat.
	float column = floor(p.x);
	p.y += particleHash(vec2(column,phase))*.94;
	vec2 cell = floor(p)+phase;
	float seed = particleHash(cell);
	vec2 offset = vec2(particleHash(cell+1.57),particleHash(cell+6.21));
	return vec3((fract(p)-(.16+offset*.68))*spacing,seed);
}

float rainLayer(vec2 p, vec2 spacing, float phase, float depth) {
	float lean = .12+uWindAcross*(.20+uStorm*.29);
	p.x += (p.y+uTime*.28)*lean;
	p.y += uTime*depth*(1.12+uStorm*.51);
	vec3 drop = particle(p,spacing,phase);
	float scale = mix(.58,1.24,drop.z);
	float width = depth*.00175*scale;
	float tail = depth*(.028+.019*uStorm)*scale;
	float streak = (1.0-smoothstep(width*.28,width,abs(drop.x))) *
		smoothstep(-tail,-tail*.10,drop.y)*(1.0-smoothstep(-tail*.08,tail*.18,drop.y));
	return streak*step(mix(.49,.22,uStorm),drop.z)*scale;
}

float snowLayer(vec2 p, vec2 spacing, float phase, float depth) {
	p.x += uTime*uWindAcross*.10+sin(p.y*7.0+uTime*.73+phase)*.018*depth;
	p.y += uTime*(.064+.087*depth);
	vec3 flake = particle(p,spacing,phase);
	float radius = .0064*depth*mix(.66,1.48,flake.z);
	float spread = 1.0-smoothstep(radius*.20,radius,length(flake.xy*vec2(1.0,.83)));
	return spread*step(.58,flake.z)*mix(.52,1.0,flake.z);
}

void main() {
	vec2 pos = vScreen*vec2(uResolution.x/uResolution.y,1.0);
	float rain = 0.0;
	float snow = 0.0;
	if (uPrecip != 2.0) {
		rain = .12*rainLayer(pos,vec2(.051,.20),19.0,.54)
			+.20*rainLayer(pos,vec2(.087,.34),7.0,1.0)
			+.25*rainLayer(pos,vec2(.153,.54),33.0,1.55);
		rain *= .78+.18*uStorm;
	}
	if (uPrecip > 1.5) {
		snow = .20*snowLayer(pos,vec2(.050,.068),18.0,.65)
			+.34*snowLayer(pos,vec2(.091,.117),2.0,1.12)
			+.42*snowLayer(pos,vec2(.169,.211),43.0,1.76);
	}
	if (uPrecip == 3.0) { rain *= .64; snow *= .71; }
	// Thunder gets one gentle sheet-lightning pulse every ~18 seconds. Reduced
	// motion holds uTime at zero, so this stays on a static, unflashed frame.
	float flashPhase = fract(uTime*.055);
	float flash = exp(-pow((flashPhase-.18)/.045,2.0))*uStorm*.35;
	vec3 tint = mix(vec3(.67,.80,.89),vec3(.97,.98,1.0),snow/max(.001,rain+snow));
	tint = mix(tint,vec3(.76,.86,1.0),flash*.45);
	gl_FragColor = vec4(tint,min(.48,rain+snow+flash*.10)*(.72+.08*uNight));
}
`;

const countyImageryVertex = `
attribute vec3 aPosition;
attribute vec2 aUv;
varying vec2 vUv;
${cameraUniforms}
uniform vec2 uClip;
void main() {
	vec3 local = aPosition-uEye;
	float depth = -dot(local,uBack);
	gl_Position = vec4(dot(local,uRight)/uFocal.x+uShift*depth,dot(local,uUp)/uFocal.y,uClip.x*depth-uClip.y,depth);
	vUv = aUv;
}
`;

const countyImageryFragment = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uImage;
uniform float uOpacity, uNight;
void main() {
	vec4 sampleColor = texture2D(uImage,vUv);
	vec3 nightColor = sampleColor.rgb*vec3(.17,.22,.33)+vec3(.018,.023,.036);
	gl_FragColor = vec4(mix(sampleColor.rgb,nightColor,uNight),uOpacity*sampleColor.a);
}
`;

function shaderProgram(gl: WebGLRenderingContext, vertex: string, fragment: string) {
	const compile = (kind: number, code: string) => {
		const shader = gl.createShader(kind)!;
		gl.shaderSource(shader, code);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader) ?? "Shader compilation failed");
		return shader;
	};
	const program = gl.createProgram()!;
	const vert = compile(gl.VERTEX_SHADER, vertex);
	const frag = compile(gl.FRAGMENT_SHADER, fragment);
	gl.attachShader(program, vert);
	gl.attachShader(program, frag);
	gl.linkProgram(program);
	gl.deleteShader(vert);
	gl.deleteShader(frag);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) ?? "Shader link failed");
	const locations = new Map<string, WebGLUniformLocation | null>();
	function location(name: string) {
		if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
		return locations.get(name) ?? null;
	}
	return {
		program,
		use: () => gl.useProgram(program),
		value: (name: string, value: number) => gl.uniform1f(location(name), value),
		pair: (name: string, value: readonly [number, number]) => gl.uniform2f(location(name), ...value),
		vector: (name: string, value: Vec) => gl.uniform3f(location(name), ...value),
		quad: (name: string, value: readonly [number, number, number, number]) => gl.uniform4f(location(name), ...value),
		sampler: (name: string, unit = 0) => gl.uniform1i(location(name), unit),
		vec4s: (name: string, data: Float32Array) => gl.uniform4fv(location(name), data),
		vec2s: (name: string, data: Float32Array) => gl.uniform2fv(location(name), data),
		attribute: (name: string, size: number, stride: number, offset: number) => {
			const index = gl.getAttribLocation(program, name);
			gl.enableVertexAttribArray(index);
			gl.vertexAttribPointer(index, size, gl.FLOAT, false, stride, offset);
			return index;
		},
	};
}

const color = (hex: string | undefined, fallback: Vec): Vec => hex
	? [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as Vec
	: fallback;

// Every entity family draws once per frame, so the whole cast costs three calls.
const entityFamilies = ["flyers", "walkers", "vessel"] as const;

const gulls = [
	[-478, 126, 342, 0], [-478, 116, 316, 1.1], [-473, 133, 297, 2.3],
	[124, 84, -305, .7], [99, 91, -304, 1.8],
] as const;

function writeGulls(buffer: Float32Array, time: number) {
	let offset = 0;
	for (const [east, up, south, phase] of gulls) {
		const alongRiver = east < 0;
		const loop = time * .13 + phase;
		const flap = Math.sin(time * 5.4 + phase) * 1.1;
		const x = east + Math.sin(loop) * (alongRiver ? 17 : 45);
		const z = south + Math.cos(loop) * (alongRiver ? 48 : 17);
		const y = up + Math.sin(loop * 2) * 3;
		const heading = Math.atan2(-Math.sin(loop) * (alongRiver ? 48 : 17), Math.cos(loop) * (alongRiver ? 17 : 45));
		const cos = Math.cos(heading), sin = Math.sin(heading);
		const vertex = (front: number, lift: number, side: number, feather: number) => {
			buffer.set([x + front * cos - side * sin, y + lift, z + front * sin + side * cos, 0, 1, 0, 22, feather], offset);
			offset += 8;
		};
		for (const sign of [-1, 1]) {
			vertex(1.2, 0, 0, .73);
			vertex(-.9, .25 + flap, sign * 2.95, .2);
			vertex(-.35, flap * .67, sign * 1.45, .88);
			vertex(1.2, 0, 0, .73);
			vertex(-.35, flap * .67, sign * 1.45, .88);
			vertex(-1.25, 0, 0, .61);
		}
	}
}

export function mountRiverRenderer(canvas: HTMLCanvasElement, mesh: Float32Array, landmarks: Float32Array, seasonalVertices: Float32Array) {
	const context = canvas.getContext("webgl", { alpha: false, antialias: true, powerPreference: "low-power" });
	if (!context) return null;
	const gl: WebGLRenderingContext = context;
	const cast = ENTITY_CAST;
	const skyPass = shaderProgram(gl, skyVertex, skyFragment);
	const overlayPass = shaderProgram(gl, overlayVertex, overlayFragment);
	const overlayBuffer = gl.createBuffer();
	// The living entities ride the world shader, so the palette uniforms come with
	// the program. A renderer that rejects them falls back to the CPU cast path.
	let world: ReturnType<typeof shaderProgram>;
	let entityGpu = false;
	try {
		world = shaderProgram(gl, worldVertexFor(cast.cast, cast.slots, cast.parts), worldFragment(Boolean(gl.getExtension("OES_standard_derivatives"))));
		entityGpu = true;
	} catch {
		world = shaderProgram(gl, worldVertex, worldFragment(Boolean(gl.getExtension("OES_standard_derivatives"))));
	}
	const weatherPass = shaderProgram(gl, skyVertex, weatherFragment);
	const countyImageryPass = shaderProgram(gl, countyImageryVertex, countyImageryFragment);
	const shadowPass = shaderProgram(gl, shadowVertex, shadowFragment);
	const geometry = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, geometry);
	gl.bufferData(gl.ARRAY_BUFFER, mesh.byteLength + landmarks.byteLength, gl.STATIC_DRAW);
	gl.bufferSubData(gl.ARRAY_BUFFER, 0, mesh);
	gl.bufferSubData(gl.ARRAY_BUFFER, mesh.byteLength, landmarks);
	type Layer = { buffer: WebGLBuffer; count: number; fadeStart: number };
	const details = new Map<string, Layer>();
	const foliage = new Map<string, Layer>();
	const foliageAlphas = new Map<string, number>();
	const seasonalLayers = new Map<string, Layer>();
	type CountyImageLayer = { image: HTMLImageElement; bounds: readonly [number, number, number, number] };
	const countyImages = new Map<string, CountyImageLayer>();
	type CountyMosaic = { texture: WebGLTexture; bounds: readonly [number, number, number, number]; fadeStart: number };
	let countyMosaic: CountyMosaic | undefined;
	type CountyParent = { texture: WebGLTexture; buffer: WebGLBuffer; bounds: readonly [number, number, number, number]; fadeStart: number };
	let countyParent: CountyParent | undefined;
	let overview: Layer | undefined;
	function upload(vertices: Float32Array): Layer | undefined {
		const buffer = gl.createBuffer();
		if (!buffer) return;
		gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
		gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
		return { buffer, count: vertices.length / 8, fadeStart: performance.now() };
	}
	for (const item of seasonalGeometry) {
		if (item.offset + item.vertices * 8 > seasonalVertices.length) continue;
		const layer = upload(seasonalVertices.subarray(item.offset, item.offset + item.vertices * 8));
		if (layer) seasonalLayers.set(item.season, layer);
	}
	const birds = gl.createBuffer();
	const flock = new Float32Array(gulls.length * 12 * 8);
	type EntityLayer = { buffer: WebGLBuffer; vertices: number };
	const entityBuffers = new Map<string, EntityLayer>();
	let entities: EntityEngine | undefined;
	const screen = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, screen);
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
	const fbo = gl.createFramebuffer();
	const depth = gl.createRenderbuffer();
	const reflection = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, reflection);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
	gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, reflection, 0);
	gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
	gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
	let mirrorWidth = 0, mirrorHeight = 0;
	const shadowFbo = gl.createFramebuffer();
	const shadowDepth = gl.createRenderbuffer();
	const shadowMap = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, shadowMap);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1024, 1024, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
	gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
	gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, shadowMap, 0);
	gl.bindRenderbuffer(gl.RENDERBUFFER, shadowDepth);
	gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, 1024, 1024);
	gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, shadowDepth);
	let lastSun = "";
	let currentSeason: RiverSeason = "summer";
	let seasonChangedAt = 0;
	let transitionFrom: Partial<Record<RiverSeason, number>> = { summer: 1 };
	const seasonNames: readonly RiverSeason[] = ["spring", "summer", "autumn", "winter"];
	function seasonWeights(now: number, reducedMotion: boolean): Partial<Record<RiverSeason, number>> {
		if (reducedMotion) return { [currentSeason]: 1 };
		const fraction = Math.max(0, Math.min(1, (now - seasonChangedAt) / 360));
		const eased = fraction * fraction * (3 - 2 * fraction);
		const weights: Partial<Record<RiverSeason, number>> = {};
		let total = 0;
		for (const name of seasonNames) {
			const from = transitionFrom[name] ?? 0;
			const target = name === currentSeason ? 1 : 0;
			const weight = from + (target - from) * eased;
			if (weight > 0) {
				weights[name] = weight;
				total += weight;
			}
		}
		if (total <= 0) return { [currentSeason]: 1 };
		for (const name of seasonNames) if (weights[name] !== undefined) weights[name] = weights[name]! / total;
		return weights;
	}

	function draw(view: OrbitView, target: Vec, env: RiverEnvironment, palette: string[], time: number, snow: number, pan: RiverPan, guide?: RiverGuide, reducedMotion = false, season: RiverSeason = "summer", overlay?: Float32Array) {
		foliageAlphas.clear();
		if (season !== currentSeason) {
			const now = performance.now();
			transitionFrom = seasonWeights(now, reducedMotion);
			currentSeason = season;
			seasonChangedAt = now;
		}
		const theme = env.theme ?? riverSeasonThemes.summer;
		const cssWidth = Math.max(1, canvas.clientWidth), cssHeight = Math.max(1, canvas.clientHeight);
		const pixelRatio = Math.min(devicePixelRatio || 1, 2, 2560 / cssWidth, Math.sqrt(3_200_000 / (cssWidth * cssHeight)));
		const width = Math.max(1, Math.round(cssWidth * pixelRatio));
		const height = Math.max(1, Math.round(cssHeight * pixelRatio));
		if (canvas.width !== width || canvas.height !== height || mirrorWidth === 0) {
			canvas.width = width;
			canvas.height = height;
			mirrorWidth = Math.ceil(width / 2);
			mirrorHeight = Math.ceil(height / 2);
			gl.bindTexture(gl.TEXTURE_2D, reflection);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, mirrorWidth, mirrorHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
			gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
			gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, mirrorWidth, mirrorHeight);
		}
		const camera = riverCamera(view, target, width / height, pan, guide);
		const wind = Math.min(1, (env.weather.windSpeedKmh ?? 10) / 48);
		const precip = env.weather.precipitation === "mixed" ? 3 :
			env.weather.precipitation === "snow" ? 2 : env.weather.precipitation === "rain" ? 1 : 0;
		const weatherVisibility = env.weather.visibilityKm ?? 22;
		const storm = precip === 1 ? Math.max(
			env.weather.status === "current" && /thunderstorm/i.test(env.weather.description ?? "") ? .9 : 0,
			Math.max(0, (wind - .38) / .62) * Math.max(0, 1 - weatherVisibility / 9),
		) : 0;
		const cloud = Math.max(env.weather.cloudCover ?? .24, storm * .97);
		const wet = precip === 1 ? 1 : env.weather.precipitation === "mixed" ? .56 : 0;
		const snowCover = Math.max(snow, precip === 3 ? .28 : precip === 2 ? .59 : 0);
		const windAngle = (env.weather.windFromDegrees ?? 218) * Math.PI / 180;
		const windDirection = [-Math.sin(windAngle), Math.cos(windAngle)] as const;
		const cloudOffset = time * wind * .025;
		const [east, up, south] = env.sun.direction;
		const lateral = Math.hypot(east, south);
		const lightRight: Vec = lateral > .001 ? [south / lateral, 0, -east / lateral] : [1, 0, 0];
		const lightUp: Vec = [up * lightRight[2], lateral, -up * lightRight[0]];
		const count = (mesh.length + landmarks.length) / 8;
		const now = performance.now();
		const fadeIn = (layer: Layer) => reducedMotion ? 1 : smoothstep(0, 320, now - layer.fadeStart);
		const detailLevel = smoothstep(CITY_DETAIL_DISTANCE, 2300, camera.distance);
		const detailAlpha = (id: string) => {
			const detail = details.get(id);
			return detail ? fadeIn(detail) * detailLevel * cityDetailOpacity(id, ...camera.center, camera.distance) : 0;
		};
		const foliageAlpha = (id: string) => {
			const layer = foliage.get(id);
			const alpha = layer ? fadeIn(layer) * detailLevel * cityDetailOpacity(id, ...camera.center, camera.distance) : 0;
			foliageAlphas.set(id, alpha);
			return alpha;
		};
		// A higher near plane keeps the terrain and street layers distinct when zoomed out.
		const near = Math.max(2, camera.distance / (camera.distance > 3200 ? 110 : 500));
		const far = Math.max(5000, camera.distance * 2.5);
		const clip = [(far + near) / (far - near), 2 * far * near / (far - near)] as const;
		const sunKey = env.sun.direction.join(",") + env.foliage.cover;
		if (up > .04 && sunKey !== lastSun) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
			gl.viewport(0, 0, 1024, 1024);
			gl.clearColor(1, 1, 1, 1);
			gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
			gl.enable(gl.DEPTH_TEST);
			shadowPass.use();
			shadowPass.vector("uSun", env.sun.direction);
			shadowPass.vector("uLightRight", lightRight);
			shadowPass.vector("uLightUp", lightUp);
			shadowPass.value("uLeaf", env.foliage.cover);
			gl.bindBuffer(gl.ARRAY_BUFFER, geometry);
			const position = shadowPass.attribute("aPosition", 3, 32, 0);
			const style = shadowPass.attribute("aStyle", 2, 32, 24);
			gl.drawArrays(gl.TRIANGLES, 0, count);
			gl.disableVertexAttribArray(position);
			gl.disableVertexAttribArray(style);
			lastSun = sunKey;
		}
		function setView(pass: typeof world) {
			pass.vector("uEye", camera.eye);
			pass.vector("uRight", camera.right);
			pass.vector("uUp", camera.up);
			pass.vector("uBack", camera.back);
			pass.pair("uFocal", camera.focal);
			pass.value("uMapScale", Math.max(1, camera.distance / 1550));
			pass.value("uShift", camera.shift);
			pass.vector("uSun", env.sun.direction);
			pass.vector("uMoon", env.moon.direction);
			pass.value("uSunRadius", env.sun.angularDiameter * Math.PI / 360);
			pass.value("uMoonRadius", env.moon.angularDiameter * Math.PI / 360);
			pass.value("uDay", env.daylight);
			pass.value("uTwilight", env.twilight);
			pass.value("uClouds", cloud);
			pass.value("uStorm", storm);
			pass.vector("uZenithDay", theme.zenithDay);
			pass.vector("uZenithNight", theme.zenithNight);
			pass.vector("uHorizonDay", theme.horizonDay);
			pass.vector("uHorizonNight", theme.horizonNight);
			pass.vector("uGroundDay", theme.groundDay);
			pass.vector("uGroundNight", theme.groundNight);
			pass.vector("uLandDay", theme.landDay);
			pass.vector("uLandNight", theme.landNight);
			pass.vector("uLakeDay", theme.lakeDay);
			pass.vector("uLakeNight", theme.lakeNight);
			pass.vector("uWaterDay", theme.waterDay);
			pass.vector("uWaterNight", theme.waterNight);
			pass.vector("uAirDay", theme.airDay);
			pass.vector("uAirNight", theme.airNight);
			pass.pair("uCloudDrift", [-windDirection[0] * cloudOffset, -windDirection[1] * cloudOffset]);
		}
		function paintScene(isReflection: boolean) {
			gl.bindFramebuffer(gl.FRAMEBUFFER, isReflection ? fbo : null);
			gl.viewport(0, 0, isReflection ? mirrorWidth : width, isReflection ? mirrorHeight : height);
			gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
			gl.disable(gl.DEPTH_TEST);
			skyPass.use();
			setView(skyPass);
			skyPass.value("uReflection", Number(isReflection));
			gl.bindBuffer(gl.ARRAY_BUFFER, screen);
			const skyIndex = skyPass.attribute("aPosition", 2, 0, 0);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			gl.disableVertexAttribArray(skyIndex);
			if (!isReflection && countyParent) {
				countyImageryPass.use();
				setView(countyImageryPass);
				countyImageryPass.pair("uClip", clip);
				countyImageryPass.value("uOpacity", .92 * (reducedMotion ? 1 : smoothstep(0, 650, performance.now() - countyParent.fadeStart)));
				countyImageryPass.value("uNight", Math.max(env.night, .64 * env.twilight));
				countyImageryPass.sampler("uImage", 0);
				gl.enable(gl.BLEND);
				gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
				gl.depthMask(false);
				gl.bindBuffer(gl.ARRAY_BUFFER, countyParent.buffer);
				countyImageryPass.attribute("aPosition", 3, 20, 0);
				countyImageryPass.attribute("aUv", 2, 20, 12);
				gl.activeTexture(gl.TEXTURE0);
				gl.bindTexture(gl.TEXTURE_2D, countyParent.texture);
				gl.drawArrays(gl.TRIANGLES, 0, 6);
				gl.depthMask(true);
				gl.disable(gl.BLEND);
			}
			gl.enable(gl.DEPTH_TEST);
			gl.depthFunc(gl.LEQUAL);
			world.use();
			setView(world);
			world.value("uReflection", Number(isReflection));
			world.value("uDetailAlpha", 1);
			world.value("uCityLayer", 0);
			world.value("uBaseVisible", Number(Boolean(overview) && !isReflection));
			world.pair("uClip", clip);
			world.quad("uCityBounds", CITY_OVERVIEW.bounds as [number, number, number, number]);
			world.quad("uDowntownBounds", [-1380, 1460, -1470, 1580]);
			// Extend coverage across interior seams as each patch fades in.
			world.quad("uWestBounds", [westPatch[0], westPatch[1] + 350, westPatch[2], westPatch[3]]);
			world.quad("uSouthBounds", [southPatch[0], southPatch[1], southPatch[2] - 350, southPatch[3]]);
			world.pair("uCoverage", [detailAlpha("west-loop"), detailAlpha("near-south-side")]);
			world.value("uNight", Math.max(env.night, .64 * env.twilight));
			world.value("uVisibility", Math.max(.01, Math.min(1, weatherVisibility / 19)));
			world.value("uWind", wind);
			world.value("uTime", time);
			world.value("uWet", wet);
			world.value("uSnow", snowCover);
			world.value("uLeaf", env.foliage.cover);
			world.value("uAutumn", env.foliage.autumn);
			world.value("uBloom", theme.bloom);
			world.vector("uFoliageSpring", theme.foliageSpring);
			world.vector("uFoliageSummer", theme.foliageSummer);
			world.vector("uFoliageAutumn", theme.foliageAutumn);
			world.vector("uBlossom", theme.blossom);
			world.pair("uResolution", [width, height]);
			world.pair("uWindDirection", windDirection);
			world.vector("uLightRight", lightRight);
			world.vector("uLightUp", lightUp);
			gl.activeTexture(gl.TEXTURE1);
			gl.bindTexture(gl.TEXTURE_2D, shadowMap);
			world.sampler("uShadow", 1);
			world.vector("uMastLow", color(palette[0], [.44, .40, .35]));
			world.vector("uMastHigh", color(palette[1] ?? palette[0], [.44, .40, .35]));
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, isReflection ? null : reflection);
			world.sampler("uMirror");
			world.value("uCountyOpacity", countyMosaic ? .92 * (reducedMotion ? 1 : smoothstep(0, 420, performance.now() - countyMosaic.fadeStart)) : 0);
			world.quad("uCountyBounds", countyMosaic?.bounds ?? [0, 1, 0, 1]);
			gl.activeTexture(gl.TEXTURE4);
			gl.bindTexture(gl.TEXTURE_2D, countyMosaic?.texture ?? null);
			world.sampler("uCountyImage", 4);
			world.value("uCountyParentOpacity", countyParent ? .78 * (reducedMotion ? 1 : smoothstep(0, 650, performance.now() - countyParent.fadeStart)) : 0);
			world.quad("uCountyParentBounds", countyParent?.bounds ?? [0, 1, 0, 1]);
			gl.activeTexture(gl.TEXTURE5);
			gl.bindTexture(gl.TEXTURE_2D, countyParent?.texture ?? null);
			world.sampler("uCountyParentImage", 5);
			gl.bindBuffer(gl.ARRAY_BUFFER, geometry);
			const inputs = [
				world.attribute("aPosition", 3, 32, 0),
				world.attribute("aNormal", 3, 32, 12),
				world.attribute("aStyle", 2, 32, 24),
			];
			function paintLayer(buffer: WebGLBuffer | null, vertices: number) {
				gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
				world.attribute("aPosition", 3, 32, 0);
				world.attribute("aNormal", 3, 32, 12);
				world.attribute("aStyle", 2, 32, 24);
				gl.drawArrays(gl.TRIANGLES, 0, vertices);
			}
			if (overview && !isReflection) {
				world.value("uCityLayer", 1);
				world.value("uDetailAlpha", fadeIn(overview));
				paintLayer(overview.buffer, overview.count);
			}
			world.value("uCityLayer", 0);
			world.value("uDetailAlpha", 1);
			paintLayer(geometry, count);
			for (const [id, detail] of details) {
				if (isReflection && id.startsWith("chicago-")) continue;
				world.value("uCityLayer", id.startsWith("chicago-") ? 2 : 0);
				world.value("uDetailAlpha", detailAlpha(id));
				paintLayer(detail.buffer, detail.count);
			}
			for (const [id, layer] of foliage) {
				if (isReflection) continue;
				world.value("uCityLayer", 2);
				world.value("uDetailAlpha", foliageAlpha(id));
				paintLayer(layer.buffer, layer.count);
			}
			world.value("uCityLayer", 0);
			world.value("uDetailAlpha", 1);
			if (!isReflection) {
				gl.enable(gl.DEPTH_TEST);
				gl.disable(gl.BLEND);
				gl.depthMask(true);
				const weights = seasonWeights(performance.now(), reducedMotion);
				const activeSeasons = seasonNames.filter((name) => (weights[name] ?? 0) > 0);
				let seasonalDraws = 0;
				let seasonalVertices = 0;
				const coverage: string[] = [];
				let coverageStart = 0;
				for (const [index, seasonName] of activeSeasons.entries()) {
					const weight = weights[seasonName] ?? 0;
					const coverageEnd = index === activeSeasons.length - 1 ? 1 : coverageStart + weight;
					coverage.push(`${seasonName}:${coverageStart.toFixed(6)}-${coverageEnd.toFixed(6)}`);
					const layer = seasonalLayers.get(seasonName);
					if (layer) {
						world.value("uSeasonStart", coverageStart);
						world.value("uSeasonEnd", coverageEnd);
						paintLayer(layer.buffer, layer.count);
						seasonalDraws += 1;
						seasonalVertices += layer.count;
					}
					coverageStart = coverageEnd;
				}
				world.value("uSeasonStart", 0);
				world.value("uSeasonEnd", 1);
				gl.depthMask(true);
				canvas.dataset.seasonal = currentSeason;
				canvas.dataset.seasonalDraws = String(seasonalDraws);
				canvas.dataset.seasonalVertices = String(seasonalVertices);
				canvas.dataset.seasonalWeights = seasonNames.map((name) => `${name}:${(weights[name] ?? 0).toFixed(6)}`).join(",");
				canvas.dataset.seasonalCoverage = coverage.join(",");
			}
			if (entities && !isReflection) {
				// The clouds follow the wind the sky and the waves already use.
				const drift = [-windDirection[0], -windDirection[1]] as const;
				const cast = { eye: camera.eye, center: camera.center, distance: camera.distance, wind: drift };
				world.value("uCityLayer", 0);
				world.value("uDetailAlpha", 1);
				if (entityGpu) {
					// The family geometry is static, so the whole cast moves by transform
					// alone from one palette update per family per frame.
					entities.cast(time, cast, reducedMotion);
					world.value("uEntity", 1);
					for (const family of entityFamilies) {
						const frame = entities.frame(family);
						if (!frame.visible) continue;
						const layer = entityBuffers.get(family);
						if (!layer) continue;
						gl.bindBuffer(gl.ARRAY_BUFFER, layer.buffer);
						world.attribute("aPosition", 3, ENTITY_STRIDE, 0);
						world.attribute("aNormal", 3, ENTITY_STRIDE, 12);
						world.attribute("aStyle", 2, ENTITY_STRIDE, 24);
						const hinge = world.attribute("aPivot", 3, ENTITY_STRIDE, 32);
						const seat = world.attribute("aSlot", 2, ENTITY_STRIDE, 44);
						world.vec4s("uBody", frame.body);
						world.vec4s("uLift", frame.lift);
						world.vec2s("uAngles", frame.angles);
						gl.drawArrays(gl.TRIANGLES, 0, layer.vertices);
						gl.disableVertexAttribArray(hinge);
						gl.disableVertexAttribArray(seat);
					}
					world.value("uEntity", 0);
				} else {
					// The CPU path writes the transformed cast into the head of the same
					// buffer, the fallback for a renderer that rejects the palette.
					entities.update(time, cast, reducedMotion);
					for (const family of entityFamilies) {
						const layer = entities.buffer(family);
						if (!layer.count) continue;
						const seat = entityBuffers.get(family);
						if (!seat) continue;
						gl.bindBuffer(gl.ARRAY_BUFFER, seat.buffer);
						// WebGL1 uploads the live range, so the legacy path slices the view.
						gl.bufferSubData(gl.ARRAY_BUFFER, 0, layer.data.subarray(0, layer.count * 8));
						world.attribute("aPosition", 3, 32, 0);
						world.attribute("aNormal", 3, 32, 12);
						world.attribute("aStyle", 2, 32, 24);
						gl.drawArrays(gl.TRIANGLES, 0, layer.count);
					}
				}
			}
				if (!isReflection && theme.gulls && env.daylight > .9 && cloud < .24 && !precip && weatherVisibility > 8) {
				writeGulls(flock, time);
				gl.bindBuffer(gl.ARRAY_BUFFER, birds);
				gl.bufferData(gl.ARRAY_BUFFER, flock, gl.DYNAMIC_DRAW);
				world.attribute("aPosition", 3, 32, 0);
				world.attribute("aNormal", 3, 32, 12);
				world.attribute("aStyle", 2, 32, 24);
				gl.drawArrays(gl.TRIANGLES, 0, flock.length / 8);
			}
			inputs.forEach((index) => gl.disableVertexAttribArray(index));
		}

		if (camera.distance < 5890) paintScene(true);
		paintScene(false);
		if (overlay?.length && overlayBuffer) {
			gl.enable(gl.DEPTH_TEST);
			gl.depthFunc(gl.LEQUAL);
			gl.depthMask(true);
			overlayPass.use();
			overlayPass.vector("uEye", camera.eye);
			overlayPass.vector("uRight", camera.right);
			overlayPass.vector("uUp", camera.up);
			overlayPass.vector("uBack", camera.back);
			overlayPass.pair("uFocal", camera.focal);
			overlayPass.pair("uClip", clip);
			overlayPass.value("uShift", camera.shift);
			gl.bindBuffer(gl.ARRAY_BUFFER, overlayBuffer);
			gl.bufferData(gl.ARRAY_BUFFER, overlay, gl.DYNAMIC_DRAW);
			const position = overlayPass.attribute("aPosition", 3, 28, 0);
			const color = overlayPass.attribute("aColor", 4, 28, 12);
			gl.drawArrays(gl.TRIANGLES, 0, overlay.length / 7);
			gl.disableVertexAttribArray(position);
			gl.disableVertexAttribArray(color);
		}
		if (precip) {
			gl.disable(gl.DEPTH_TEST);
			gl.enable(gl.BLEND);
			gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
			weatherPass.use();
			weatherPass.pair("uResolution", [width, height]);
			weatherPass.value("uPrecip", precip);
			weatherPass.value("uTime", time);
			const crosswind = windDirection[0]*camera.right[0]+windDirection[1]*camera.right[2];
			weatherPass.value("uWindAcross", crosswind*(.32+.68*wind));
			weatherPass.value("uStorm", storm);
			weatherPass.value("uNight", env.night);
			gl.bindBuffer(gl.ARRAY_BUFFER, screen);
			const index = weatherPass.attribute("aPosition", 2, 0, 0);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
			gl.disableVertexAttribArray(index);
			gl.disable(gl.BLEND);
		}
		return camera;
	}

	return {
		draw,
		setCountyParentImagery(bounds: readonly [number, number, number, number], image: HTMLImageElement) {
			const texture = gl.createTexture();
			const buffer = gl.createBuffer();
			if (!texture || !buffer) return false;
			gl.activeTexture(gl.TEXTURE5);
			gl.bindTexture(gl.TEXTURE_2D, texture);
			// Atlas z increases south, and v=0 is the image's north row.
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); }
			catch { gl.deleteTexture(texture); gl.deleteBuffer(buffer); return false; }
			const [west, east, north, south] = bounds;
			gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
			gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
				west, -4, north, 0, 0, east, -4, north, 1, 0, east, -4, south, 1, 1,
				west, -4, north, 0, 0, east, -4, south, 1, 1, west, -4, south, 0, 1,
			]), gl.STATIC_DRAW);
			if (countyParent) { gl.deleteTexture(countyParent.texture); gl.deleteBuffer(countyParent.buffer); }
			countyParent = { texture, buffer, bounds, fadeStart: performance.now() };
			return true;
		},
		addCountyImagery(id: string, bounds: readonly [number, number, number, number], image: HTMLImageElement) {
			if (countyImages.has(id)) return true;
			countyImages.set(id, { image, bounds });
			return true;
		},
		setCountyImagery(ids: string[]) {
			(gl.canvas as HTMLCanvasElement).dataset.countyMosaic = "building";
			const layers = ids.map((id) => ({ id, layer: countyImages.get(id) })).filter((entry) => entry.layer);
			if (layers.length !== ids.length || !layers.length) { (gl.canvas as HTMLCanvasElement).dataset.countyMosaic = `missing:${layers.length}/${ids.length}`; return false; }
			const parts = layers.map(({ id, layer }) => ({ id, layer: layer! }));
			const columns = [...new Set(parts.map(({ id }) => Number(id.split("/")[1])))].sort((a, b) => a - b);
			const rows = [...new Set(parts.map(({ id }) => Number(id.split("/")[2])))].sort((a, b) => a - b);
			const cell = parts[0].layer.image.naturalWidth;
			if (!cell || parts.some(({ layer }) => layer.image.naturalWidth !== cell || layer.image.naturalHeight !== cell)) { (gl.canvas as HTMLCanvasElement).dataset.countyMosaic = "invalid-dimensions"; return false; }
			const canvas = document.createElement("canvas");
			const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048;
			const scale = Math.min(1, maxTextureSize / (columns.length * cell), maxTextureSize / (rows.length * cell));
			canvas.width = Math.max(1, Math.floor(columns.length * cell * scale));
			canvas.height = Math.max(1, Math.floor(rows.length * cell * scale));
			const context = canvas.getContext("2d");
			if (!context) { (gl.canvas as HTMLCanvasElement).dataset.countyMosaic = "canvas-unavailable"; return false; }
			const tileWidth = canvas.width / columns.length;
			const tileHeight = canvas.height / rows.length;
			for (const { id, layer } of parts) {
				const [, xValue, yValue] = id.split("/");
				context.drawImage(layer.image, 0, 0, cell, cell,
					columns.indexOf(Number(xValue)) * tileWidth, rows.indexOf(Number(yValue)) * tileHeight, tileWidth, tileHeight);
			}
			const minX = Math.min(...parts.map(({ layer }) => layer.bounds[0]));
			const maxX = Math.max(...parts.map(({ layer }) => layer.bounds[1]));
			const minZ = Math.min(...parts.map(({ layer }) => layer.bounds[2]));
			const maxZ = Math.max(...parts.map(({ layer }) => layer.bounds[3]));
			const texture = gl.createTexture();
			if (!texture) { (gl.canvas as HTMLCanvasElement).dataset.countyMosaic = "texture-unavailable"; return false; }
			gl.activeTexture(gl.TEXTURE4);
			gl.bindTexture(gl.TEXTURE_2D, texture);
			// Tile rows are assembled north to south, matching local z and v.
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas); }
			catch { gl.deleteTexture(texture); (gl.canvas as HTMLCanvasElement).dataset.countyMosaic = "texture-upload-failed"; return false; }
			if (countyMosaic) gl.deleteTexture(countyMosaic.texture);
			countyMosaic = { texture, bounds: [minX, maxX, minZ, maxZ], fadeStart: performance.now() };
			(gl.canvas as HTMLCanvasElement).dataset.countyMosaic = `ready:${canvas.width}x${canvas.height}`;
			return true;
		},
		keepCountyImagery(ids: string[]) {
			for (const [id, tile] of countyImages) {
				if (ids.includes(id)) continue;
				countyImages.delete(id);
			}
		},
		get countyImageryIds() { return [...countyImages.keys()].sort(); },
		addOverview(mesh: Float32Array) {
			overview ??= upload(mesh);
			return Boolean(overview);
		},
		keepDetails(ids: string[], foliageIds: string[] = ids) {
			for (const [id, detail] of details) {
				if (ids.includes(id)) continue;
				gl.deleteBuffer(detail.buffer);
				details.delete(id);
			}
			for (const [id, layer] of foliage) {
				if (foliageIds.includes(id)) continue;
				gl.deleteBuffer(layer.buffer);
				foliage.delete(id);
			}
		},
		setEntities(engine: EntityEngine) {
			entities = engine;
			if (!entityBuffers.size) {
				for (const family of entityFamilies) {
					const layer = engine.static(family);
					const buffer = gl.createBuffer();
					if (!buffer) continue;
					gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
					// The family geometry carries every instance and never changes, so it
					// uploads once and the per-frame work is a transform palette.
					gl.bufferData(gl.ARRAY_BUFFER, layer.data, gl.STATIC_DRAW);
					entityBuffers.set(family, { buffer, vertices: layer.vertices });
				}
			}
			return Boolean(entities);
		},
		get entityState() {
			return entities ? { visible: entities.visible, models: entities.models, drawCalls: entities.drawCalls } : null;
		},
		addDetail(id: string, mesh: Float32Array) {
			if (details.has(id)) return true;
			const layer = upload(mesh);
			if (!layer) return false;
			details.set(id, layer);
			return true;
		},
		addFoliage(id: string, mesh: Float32Array) {
			if (foliage.has(id)) return true;
			const layer = upload(mesh);
			if (!layer) return false;
			foliage.set(id, layer);
			return true;
		},
		get foliageIds() { return [...foliage.keys()].sort(); },
		get foliageOpacity() { return [...foliageAlphas].sort(([a], [b]) => a.localeCompare(b)); },
		get foliageByteSize() { return [...foliage.values()].reduce((total, layer) => total + layer.count * 32, 0); },
		get foliageTriangleCount() { return [...foliage.values()].reduce((total, layer) => total + layer.count / 3, 0); },
		get detailIds() { return [...details.keys()].sort(); },
		dispose() {
			for (const { buffer } of details.values()) gl.deleteBuffer(buffer);
			for (const { buffer } of foliage.values()) gl.deleteBuffer(buffer);
			for (const { buffer } of seasonalLayers.values()) gl.deleteBuffer(buffer);
			if (overview) gl.deleteBuffer(overview.buffer);
			if (countyMosaic) gl.deleteTexture(countyMosaic.texture);
			gl.deleteProgram(countyImageryPass.program);
			gl.deleteProgram(skyPass.program);
			gl.deleteProgram(world.program);
			gl.deleteProgram(weatherPass.program);
			gl.deleteProgram(shadowPass.program);
			gl.deleteFramebuffer(shadowFbo);
			gl.deleteRenderbuffer(shadowDepth);
			gl.deleteTexture(shadowMap);
			gl.deleteBuffer(geometry);
			gl.deleteBuffer(screen);
			gl.deleteBuffer(birds);
			for (const layer of entityBuffers.values()) gl.deleteBuffer(layer.buffer);
			gl.deleteFramebuffer(fbo);
			gl.deleteRenderbuffer(depth);
			gl.deleteTexture(reflection);
			gl.deleteProgram(overlayPass.program);
			if (overlayBuffer) gl.deleteBuffer(overlayBuffer);
		},
	};
}
