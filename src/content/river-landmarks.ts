// Local metres in the downtown gen-map scene. The vertical coordinate is a camera aim point.
export const riverLandmarks = {
  willis: { name: "Willis Tower", building: "Willis Tower", target: [-282.44, 234, 657.10] },
  marina: { name: "Marina City", building: "Marina City (east)", target: [305.9, 85, -364.6] },
  wrigley: { name: "Wrigley Building", building: "Wrigley Building (north tower)", target: [431.9, 45, -761.8] },
  tribune: { name: "Tribune Tower", building: "Tribune Tower", target: [553.7, 52, -838.8] },
  aqua: { name: "Aqua Tower", building: "Aqua Tower", target: [838.1, 95, -369.4] },
  trade: { name: "Chicago Board of Trade", building: "Chicago Board of Trade", target: [2, 64, 750] },
} as const;

export type RiverLandmark = keyof typeof riverLandmarks;
export const landmarkKeys = Object.keys(riverLandmarks) as RiverLandmark[];
