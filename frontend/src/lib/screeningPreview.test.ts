import { describe, expect, it } from "vitest";
import { findPreviewSlot } from "./screeningPreview";

const slot = { id: "sample", format: "imax", language: "Hindi", time: "08:00 PM", format_label: "IMAX-style", screen: "Reference auditorium" };

describe("screening preview metadata", () => {
  it("accepts an exact configured preview, not tampered URL values", () => {
    const layout = { showtimes: [null, {}, slot] };
    expect(findPreviewSlot(layout, "imax", "Hindi", "08:00 PM")).toEqual(slot);
    expect(findPreviewSlot(layout, "imax", "Hindi", "99:00 PM")).toBeUndefined();
    expect(findPreviewSlot(layout, "dolby", "Hindi", "08:00 PM")).toBeUndefined();
    expect(findPreviewSlot(layout, "imax", "Other", "08:00 PM")).toBeUndefined();
    expect(findPreviewSlot(undefined, "imax", "Hindi", "08:00 PM")).toBeUndefined();
  });
});
