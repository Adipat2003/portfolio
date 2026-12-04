import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const load=(file)=>{
  const source=readFileSync(new URL(file,import.meta.url),"utf8");
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  const module={exports:{}};
  new Function("require","module","exports",js)(()=>null,module,module.exports);
  return module.exports;
};
const theme=load("../src/content/map-theme.ts");
const seasonModule=load("../src/content/season.ts");
const seasons=JSON.parse(readFileSync(new URL("../content/seasons.json",import.meta.url),"utf8"));
const engine=seasonModule.buildSeasons(seasons);
const argsFor=(season,overrides={})=>{
  const p=engine.paletteFor(season);
  return {season,accent:p.accent,sky:p.sky,lights:p.lights,dyeActive:false,hour:12,...overrides};
};
// (a) four distinct themes, overlay and parkPattern pinned per season.
const expected={winter:["snow","snow"],spring:["petals","leaf"],summer:["haze","shimmer"],fall:["leaves","litter"]};
const themes={};
for(const season of ["winter","spring","summer","fall"]){
  const t=theme.mapThemeFor(argsFor(season));
  themes[season]=t;
  assert.equal(t.season,season);
  assert.equal(t.overlay,expected[season][0],`${season} overlay`);
  assert.equal(t.parkPattern,expected[season][1],`${season} parkPattern`);
  assert.equal(t.dyeActive,false);
}
assert.equal(new Set(Object.values(themes).map((t)=>JSON.stringify(t))).size,4,"the four seasonal themes are distinct");
// The hour shifts sky/light within a season but never the surface palette.
const night=theme.mapThemeFor(argsFor("fall",{hour:23}));
const noon=theme.mapThemeFor(argsFor("fall",{hour:12}));
assert.notEqual(night.light.intensity,noon.light.intensity,"hour shifts light intensity");
assert.notEqual(night.sky["sky-horizon-blend"],noon.sky["sky-horizon-blend"],"hour shifts sky blend");
assert.equal(night.water,noon.water,"hour never changes the surface palette");
assert.equal(night.park,noon.park,"hour never changes parks");
console.log("PASS map-theme-check (a): four distinct seasonal themes, overlay/parkPattern per season, hour shifts only sky/light");
// (b) river dye window Mar 14..20 UTC, and only spring dye recolors the waterway.
assert.equal(seasonModule.riverDyeActive(new Date(Date.UTC(2026,2,13))),false,"Mar 13 is outside the dye window");
for(let day=14;day<=20;day++) assert.equal(seasonModule.riverDyeActive(new Date(Date.UTC(2026,2,day))),true,`Mar ${day} is inside the dye window`);
assert.equal(seasonModule.riverDyeActive(new Date(Date.UTC(2026,2,21))),false,"Mar 21 is outside the dye window");
assert.equal(engine.seasonFor(new Date(Date.UTC(2026,2,25,12))),"spring","late March is spring in America/Chicago");
for(const season of ["winter","spring","summer","fall"]){
  const plain=theme.mapThemeFor(argsFor(season,{dyeActive:false}));
  const dyed=theme.mapThemeFor(argsFor(season,{dyeActive:true}));
  if(season==="spring") assert.notEqual(dyed.waterway,plain.waterway,"spring dye recolors the waterway");
  else assert.equal(dyed.waterway,plain.waterway,`${season} dye leaves the waterway alone`);
  if(season!=="spring") assert.equal(dyed.overlay,plain.overlay,"dye never changes the overlay outside spring");
}
const dyedSpring=theme.mapThemeFor(argsFor("spring",{dyeActive:true}));
assert.equal(dyedSpring.dyeActive,true,"dyeActive is echoed on the theme");
console.log("PASS map-theme-check (b): dye window Mar 14..20 UTC via buildSeasons/riverDyeActive, spring-only waterway recolor");
// (c) applyStyleTheme on a small sample style.
const sample={version:8,sources:{vector:{type:"vector",tiles:["https://tiles.example/{z}/{x}/{y}.pbf"]}},layers:[
  {id:"background",type:"background",paint:{"background-color":"#000000"}},
  {id:"water",type:"fill",source:"vector","source-layer":"water",paint:{"fill-color":"#111111"}},
  {id:"building",type:"fill",source:"vector","source-layer":"building",paint:{"fill-color":"#222222","fill-outline-color":"#333333"}},
  {id:"highway_minor",type:"line",source:"vector","source-layer":"road",paint:{"line-color":"#444444","line-width":2}},
  {id:"mystery-custom",type:"fill",source:"vector","source-layer":"other",paint:{"fill-color":"#abcdef"}},
]};
const before=structuredClone(sample);
const themed=theme.applyStyleTheme(sample,themes.spring);
const byId=(style,id)=>style.layers.find((layer)=>layer.id===id);
assert.notEqual(themed,sample,"applyStyleTheme returns a new style object");
assert.deepEqual(sample,before,"applyStyleTheme never mutates the input style");
assert.equal(byId(themed,"background").paint["background-color"],themes.spring.background,"background recolored");
assert.equal(byId(themed,"water").paint["fill-color"],themes.spring.water,"water recolored");
assert.equal(byId(themed,"building").paint["fill-color"],themes.spring.buildingFill,"building fill recolored");
assert.equal(byId(themed,"building").paint["fill-outline-color"],themes.spring.buildingOutline,"building outline recolored");
assert.equal(byId(themed,"highway_minor").paint["line-color"],themes.spring.roadMinor,"known road layer recolored");
assert.equal(byId(themed,"highway_minor").paint["line-width"],2,"untouched paint properties survive");
assert.equal(byId(themed,"mystery-custom").paint["fill-color"],"#abcdef","unknown layer ids are skipped");
assert.equal(themed.sky["sky-color"],themes.spring.sky["sky-color"],"root sky set from theme");
assert.equal(themed.sky["fog-color"],themes.spring.sky["fog-color"],"sky fog set from theme");
assert.equal(themed.light.intensity,themes.spring.light.intensity,"root light set from theme");
assert.deepEqual(themed.light.position,themes.spring.light.position,"light position set from theme");
assert.ok(!byId(sample,"waterway"),"sample has no waterway layer");
assert.doesNotThrow(()=>theme.applyStyleTheme(sample,themes.winter),"missing known layers are skipped without error");
console.log("PASS map-theme-check (c): applyStyleTheme recolors known layers, sets root sky+light, skips missing/unknown layers, input unmutated");
console.log("map-theme-check: PASS (seasonal themes, dye window, style theming)");
