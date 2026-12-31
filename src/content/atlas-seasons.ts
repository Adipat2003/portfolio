export type ChicagoSeason = "spring" | "summer" | "autumn" | "winter";
export type RiverRgb = readonly [red: number, green: number, blue: number];

export type RiverSeasonTheme = {
  label: string;
  zenithDay: RiverRgb;
  zenithNight: RiverRgb;
  horizonDay: RiverRgb;
  horizonNight: RiverRgb;
  groundDay: RiverRgb;
  groundNight: RiverRgb;
  landDay: RiverRgb;
  landNight: RiverRgb;
  lakeDay: RiverRgb;
  lakeNight: RiverRgb;
  waterDay: RiverRgb;
  waterNight: RiverRgb;
  airDay: RiverRgb;
  airNight: RiverRgb;
  foliageSpring: RiverRgb;
  foliageSummer: RiverRgb;
  foliageAutumn: RiverRgb;
  blossom: RiverRgb;
  bloom: number;
  snow: number;
  gulls: boolean;
};

// Linear RGB values are consumed directly by the WebGL shaders.
export const riverSeasonThemes: Record<ChicagoSeason, RiverSeasonTheme> = {
  spring: {
    label: "City in Bloom",
    zenithDay: [.22, .55, .82], zenithNight: [.15, .11, .28],
    horizonDay: [.72, .88, .91], horizonNight: [.39, .23, .41],
    groundDay: [.58, .68, .61], groundNight: [.12, .17, .22],
    landDay: [.63, .69, .55], landNight: [.14, .19, .19],
    lakeDay: [.16, .43, .53], lakeNight: [.10, .20, .30],
    waterDay: [.055, .35, .35], waterNight: [.055, .15, .21],
    airDay: [.68, .83, .87], airNight: [.17, .23, .33],
    foliageSpring: [.56, .72, .33], foliageSummer: [.29, .56, .23], foliageAutumn: [.42, .51, .25],
    blossom: [.95, .69, .73], bloom: 1, snow: 0, gulls: true,
  },
  summer: {
    label: "Lake and Festival City",
    zenithDay: [.19, .48, .78], zenithNight: [.08, .18, .29],
    horizonDay: [.68, .84, .92], horizonNight: [.18, .36, .52],
    groundDay: [.62, .66, .56], groundNight: [.12, .17, .22],
    landDay: [.66, .68, .54], landNight: [.13, .17, .18],
    lakeDay: [.10, .39, .58], lakeNight: [.11, .20, .31],
    waterDay: [.035, .29, .38], waterNight: [.05, .14, .22],
    airDay: [.70, .81, .88], airNight: [.17, .23, .35],
    foliageSpring: [.39, .59, .27], foliageSummer: [.30, .57, .20], foliageAutumn: [.51, .45, .22],
    blossom: [.92, .82, .56], bloom: 0, snow: 0, gulls: true,
  },
  autumn: {
    label: "Copper Routes",
    zenithDay: [.36, .48, .66], zenithNight: [.22, .10, .12],
    horizonDay: [.88, .72, .53], horizonNight: [.46, .22, .20],
    groundDay: [.64, .57, .46], groundNight: [.19, .13, .17],
    landDay: [.66, .57, .42], landNight: [.22, .15, .14],
    lakeDay: [.19, .33, .43], lakeNight: [.15, .17, .25],
    waterDay: [.12, .23, .28], waterNight: [.10, .12, .19],
    airDay: [.78, .68, .56], airNight: [.25, .18, .27],
    foliageSpring: [.45, .43, .23], foliageSummer: [.43, .39, .20], foliageAutumn: [.72, .32, .14],
    blossom: [.83, .58, .31], bloom: 0, snow: 0, gulls: true,
  },
  winter: {
    label: "White City and Warm Windows",
    zenithDay: [.28, .50, .76], zenithNight: [.09, .25, .40],
    horizonDay: [.80, .88, .94], horizonNight: [.20, .43, .55],
    groundDay: [.80, .86, .90], groundNight: [.16, .22, .29],
    landDay: [.79, .84, .86], landNight: [.19, .25, .32],
    lakeDay: [.32, .53, .65], lakeNight: [.14, .24, .34],
    waterDay: [.17, .35, .45], waterNight: [.09, .17, .27],
    airDay: [.78, .87, .93], airNight: [.20, .28, .39],
    foliageSpring: [.25, .32, .26], foliageSummer: [.22, .30, .24], foliageAutumn: [.38, .30, .22],
    blossom: [.83, .88, .91], bloom: 0, snow: .82, gulls: false,
  },
};

export function riverSeasonForMonth(month: number): ChicagoSeason {
  if (month >= 3 && month <= 5) return "spring";
  if (month >= 6 && month <= 8) return "summer";
  if (month >= 9 && month <= 11) return "autumn";
  return "winter";
}
