type Checkpoints = {
  duration: number;
  loop?: boolean;
  points: [
    number,
    number,
    "opacity" | "a" | "b" | "c" | "d" | "e" | "f",
    number,
  ][];
};
export type Observation = {
  id?: string;
  timelineExact: boolean;
  sampleParity: boolean;
  timingMatches: boolean;
  seekMatches: boolean;
  playbackClock?: boolean;
  maxDelta: number;
  anchorDelta: number;
  referenceMoved: boolean;
  runtimeMoved: boolean;
  maxRGB: number;
  changedPixelFraction: number;
};
// Independent checkpoints. Times are milliseconds and describe the upstream
// timings or the explicit web model. Never derive these from the candidate IR.
function panels(exit: number, entry: number): Checkpoints {
  return {
    duration: 400,
    points: [
      [70, 0, "opacity", 0.5],
      [140, 1, "opacity", 0],
      [270, 1, "opacity", 0.5],
      [200, 0, "a", exit],
      [200, 1, "a", entry],
    ],
  };
}
export const expected: Record<string, Checkpoints> = {
  board: {
    duration: 1000,
    points: [
      [500, 4, "e", -16],
      [500, 5, "a", 0.7],
      [500, 6, "b", -Math.SQRT1_2],
      [500, 7, "opacity", 0.5],
      [1000, 11, "opacity", 1],
    ],
  },
  pulse: {
    duration: 2000,
    loop: true,
    points: [
      [0, 0, "opacity", 0.3],
      [200, 0, "opacity", 1],
      [1100, 0, "opacity", 0.65],
      [2000, 0, "opacity", 0.3],
    ],
  },
  "fade-in": {
    duration: 1000,
    points: [
      [0, 0, "opacity", 0],
      [500, 0, "opacity", 0.5],
      [1000, 0, "opacity", 1],
    ],
  },
  "fade-out": {
    duration: 1000,
    points: [
      [0, 0, "opacity", 1],
      [500, 0, "opacity", 0.315357],
      [1000, 0, "opacity", 0],
    ],
  },
  "scale-in": {
    duration: 150,
    points: [
      [0, 0, "a", 0.5],
      [0, 0, "opacity", 0],
      [150, 0, "a", 1],
      [150, 0, "opacity", 1],
    ],
  },
  through: panels(1, 0.96),
  forward: panels(1.05, 0.9),
  back: panels(0.9, 1.05),
};
export const limits = { property: 0.0001, channel: 4, changedFraction: 0.01 };
export function verdict(r: Observation) {
  const checks = {
    timeline: r.timelineExact && r.sampleParity,
    timing:
      r.timingMatches &&
      r.seekMatches &&
      (r.id !== "pulse" || r.playbackClock === true),
    properties:
      r.maxDelta <= limits.property && r.anchorDelta <= limits.property,
    activity: r.referenceMoved && r.runtimeMoved,
    pixels:
      r.maxRGB <= limits.channel &&
      r.changedPixelFraction < limits.changedFraction,
  };
  return { checks, passed: Object.values(checks).every((v) => v === true) };
}
