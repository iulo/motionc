import type { captureMotion } from "@motionc/figma/capture";
export type Capture = ReturnType<typeof captureMotion>;
export type Request = { action: "read" | "video" };
export type Reply =
  | { capture: Capture; video: boolean }
  | { error: string }
  | { videoError: string }
  | { bytes: Uint8Array };
