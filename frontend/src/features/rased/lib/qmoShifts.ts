/**
 * Munaubah (shift) time boundaries shared by the QMO resource chart and table
 * so "current shift" always means the same thing everywhere:
 *   Shift 1 → 06:00–14:00 · Shift 2 → 14:00–22:00 · Shift 3 → 22:00–06:00
 */

export type QmoShiftId = "1" | "2" | "3";

// Local calendar day (not UTC) — shift boundaries are wall-clock times, so the
// date comparison has to use the same clock as getHours().
function localTodayKey(): string {
  const now = new Date();
  const month = `${now.getMonth() + 1}`.padStart(2, "0");
  const day = `${now.getDate()}`.padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function shiftIdForHour(hour: number): QmoShiftId {
  if (hour >= 6 && hour < 14) return "1";
  if (hour >= 14 && hour < 22) return "2";
  return "3";
}

/** Current munaubah for a date — only meaningful for today, null otherwise. */
export function currentShiftIdForDate(date: string): QmoShiftId | null {
  if (date !== localTodayKey()) return null;
  return shiftIdForHour(new Date().getHours());
}
