export type SceneLighting = "open" | "preshow" | "screening" | "inspection" | "emergency";

export const SCENE_LIGHTING_LABELS: Record<SceneLighting, string> = {
  open: "House open",
  preshow: "Pre-show",
  screening: "Screening",
  inspection: "Seat inspection",
  emergency: "Emergency preview",
};

export function defaultLightingForVenue(venueType?: string): SceneLighting {
  return venueType === "cinema" ? "screening" : "open";
}
