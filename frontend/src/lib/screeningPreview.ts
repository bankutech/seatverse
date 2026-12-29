import type { ShowtimeSlot } from "./types";

export function findPreviewSlot(layout: Record<string, unknown> | undefined, format: string | null, language: string | null, time: string | null): ShowtimeSlot | undefined {
  if (!format || !language || !time || !Array.isArray(layout?.showtimes)) return undefined;
  return (layout.showtimes as unknown[]).find((value): value is ShowtimeSlot => {
    if (!value || typeof value !== "object") return false;
    const slot = value as Partial<ShowtimeSlot>;
    return typeof slot.id === "string" && slot.format === format && slot.language === language && slot.time === time &&
      typeof slot.format_label === "string" && typeof slot.screen === "string";
  });
}
