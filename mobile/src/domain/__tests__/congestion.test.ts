import {
  congestionLevelFromScore,
  congestionScoreFromCapacityUtilization,
} from "../congestion";

describe("congestion levels", () => {
  it("maps scores to the four bands", () => {
    expect(congestionLevelFromScore(10)).toBe("low");
    expect(congestionLevelFromScore(40)).toBe("moderate");
    expect(congestionLevelFromScore(70)).toBe("high");
    expect(congestionLevelFromScore(90)).toBe("severe");
  });

  it("clamps out-of-range scores", () => {
    expect(congestionLevelFromScore(-5)).toBe("low");
    expect(congestionLevelFromScore(150)).toBe("severe");
  });
});

describe("congestionScoreFromCapacityUtilization", () => {
  it("returns null for missing utilization", () => {
    expect(congestionScoreFromCapacityUtilization(null)).toBeNull();
    expect(congestionScoreFromCapacityUtilization(undefined)).toBeNull();
  });

  it("rises monotonically with utilization", () => {
    const low = congestionScoreFromCapacityUtilization(40)!;
    const mid = congestionScoreFromCapacityUtilization(80)!;
    const high = congestionScoreFromCapacityUtilization(100)!;
    expect(low).toBeLessThan(mid);
    expect(mid).toBeLessThan(high);
  });
});
