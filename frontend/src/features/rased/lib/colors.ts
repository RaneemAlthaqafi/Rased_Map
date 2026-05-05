/**
 * Per-direction accent palette.
 *
 * Each of the four traffic groups has its own distinct colour:
 *   - Arrival   (1) — warm orange
 *   - Departure (2) — sky blue   (cool counterpart of arrival)
 *   - Import    (3) — amber gold
 *   - Export    (4) — mint green (cool counterpart of import)
 *
 * Incoming directions use warm tones, outgoing use cool tones, so the user
 * can read direction-of-flow at a glance even without labels.
 */
export const GROUP_ACCENTS: Record<number, string> = {
  1: "#F08C3A",
  2: "#5DADE2",
  3: "#FABB33",
  4: "#4FCC8A",
};

export function colorForGroup(group: number): string {
  return GROUP_ACCENTS[group] ?? "#F08C3A";
}

/** Used when a segment-level UI is generic and the group hasn't been picked. */
export const PASSENGER_NEUTRAL = "#F08C3A";
export const CARGO_NEUTRAL = "#FABB33";
