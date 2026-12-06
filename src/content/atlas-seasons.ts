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
    zenithDay: [.22, .55, .82], zenithNight: [.025, .05, .105],
    horizonDay: [.72, .88, .91], horizonNight: [.11, .16, .23],
    groundDay: [.58, .68, .61], groundNight: [.09, .13, .15],
    landDay: [.63, .69, .55], landNight: [.10, .14, .14],
    lakeDay: [.16, .43, .53], lakeNight: [.055, .11, .16],
    waterDay: [.055, .35, .35], waterNight: [.025, .075, .095],
    airDay: [.68, .83, .87], airNight: [.12, .17, .23],
    foliageSpring: [.46, .62, .28], foliageSummer: [.32, .52, .24], foliageAutumn: [.40, .48, .25],
    blossom: [.95, .69, .73], bloom: 1, snow: 0, gulls: true,
  },
  summer: {
    label: "Lake and Festival City",
    zenithDay: [.19, .48, .78], zenithNight: [.024, .044, .093],
    horizonDay: [.68, .84, .92], horizonNight: [.101, .146, .22],
    groundDay: [.62, .66, .56], groundNight: [.085, .12, .15],
    landDay: [.66, .68, .54], landNight: [.092, .12, .13],
    lakeDay: [.10, .39, .58], lakeNight: [.064, .107, .16],
    waterDay: [.035, .29, .38], waterNight: [.026, .061, .096],
    airDay: [.70, .81, .88], airNight: [.12, .16, .236],
    foliageSpring: [.38, .56, .27], foliageSummer: [.28, .47, .22], foliageAutumn: [.48, .42, .22],
    blossom: [.92, .82, .56], bloom: 0, snow: 0, gulls: true,
  },
  autumn: {
    label: "Copper Routes",
    zenithDay: [.36, .48, .66], zenithNight: [.055, .052, .105],
    horizonDay: [.88, .72, .53], horizonNight: [.17, .13, .20],
    groundDay: [.64, .57, .46], groundNight: [.12, .105, .13],
    landDay: [.66, .57, .42], landNight: [.14, .12, .12],
    lakeDay: [.19, .33, .43], lakeNight: [.07, .10, .15],
    waterDay: [.12, .23, .28], waterNight: [.035, .065, .09],
    airDay: [.78, .68, .56], airNight: [.17, .15, .21],
    foliageSpring: [.45, .43, .23], foliageSummer: [.43, .39, .20], foliageAutumn: [.72, .32, .14],
    blossom: [.83, .58, .31], bloom: 0, snow: 0, gulls: true,
  },
  winter: {
    label: "White City and Warm Windows",
    zenithDay: [.28, .50, .76], zenithNight: [.025, .045, .10],
    horizonDay: [.80, .88, .94], horizonNight: [.10, .15, .24],
    groundDay: [.80, .86, .90], groundNight: [.10, .14, .20],
    landDay: [.79, .84, .86], landNight: [.12, .15, .19],
    lakeDay: [.32, .53, .65], lakeNight: [.07, .12, .19],
    waterDay: [.17, .35, .45], waterNight: [.035, .075, .12],
    airDay: [.78, .87, .93], airNight: [.13, .18, .27],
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
