/** Tiny linear-scale helpers shared by the SVG charts. Pure + testable. */

export interface Extent {
  min: number;
  max: number;
}

export function extentOf(values: (number | null | undefined)[], pad = 0.08): Extent {
  const nums = values.filter((v): v is number => v != null && Number.isFinite(v));
  if (nums.length === 0) return { min: 0, max: 1 };
  let min = Math.min(...nums);
  let max = Math.max(...nums);
  if (min === max) {
    // Avoid a zero-height range.
    const delta = Math.abs(min) > 0 ? Math.abs(min) * 0.1 : 1;
    min -= delta;
    max += delta;
  }
  const span = max - min;
  return { min: Math.max(0, min - span * pad), max: max + span * pad };
}

export function makeXScale(count: number, width: number, padX: number) {
  const usable = Math.max(1, width - padX * 2);
  return (i: number) => padX + (count <= 1 ? usable / 2 : (i / (count - 1)) * usable);
}

export function makeYScale(extent: Extent, height: number, padY: number) {
  const usable = Math.max(1, height - padY * 2);
  const span = extent.max - extent.min || 1;
  return (v: number) => padY + usable - ((v - extent.min) / span) * usable;
}
