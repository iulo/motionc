// Expose the standalone player through @motionc/cli/runtime.
export {
  createSampler,
  createColumnSampler,
  indexedKey,
  sampleIndexed,
  prepareBezier12,
  type IndexedTrack,
  createTrackReader,
  trackIndex,
  bindSampler,
  clipInfo,
  clipPrecision,
  type Precision,
  type RuntimeClip,
  type RuntimeLayer,
  type MotionWriter,
} from "@motionc/runtime";
