// Build-time entry only. Keep the encoder out of player imports and use
// exactly the same group order as the sampler, including tied start times.
import {
  plan,
  WINDOW_BASE,
  WINDOW_MS,
  type Group,
  type RuntimeClip,
} from "./runtime.js";

function columns(groups: Group[], start: number, end: number) {
  let text = "",
    previous = 0;
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (g.start >= end) break;
    if (g.end < start) continue;
    for (let j = 1; j < g.times.length && g.times[j - 1] < end; j++) {
      // Include incoming changes at the left boundary, even zero-time ties.
      if (g.times[j] < start) continue;
      if (
        g.values[j] !== g.values[j - 1] ||
        g.extra?.some((c) => c.values[j] !== c.values[j - 1])
      ) {
        text += String.fromCharCode(WINDOW_BASE + i - previous);
        previous = i;
        break;
      }
    }
  }
  return text;
}

function writers(activity: (number[] | null)[], start: number, end: number) {
  let text = "",
    previous = 0;
  for (let i = 0; i < activity.length; i++) {
    const ranges = activity[i];
    if (ranges) {
      let j = 0;
      while (j < ranges.length && ranges[j + 1] < start) j += 2;
      if (j === ranges.length || ranges[j] >= end) continue;
      if (ranges[j] > start || ranges[j + 1] < end) {
        text += String.fromCharCode(WINDOW_BASE + 2 * (i - previous));
        previous = i;
        continue;
      }
    }
    text += String.fromCharCode(WINDOW_BASE + 2 * (i - previous) + 1);
    previous = i;
  }
  return text;
}

/** Generate paired time-window tables from validated, unpacked columns. */
export function buildWindows(clip: RuntimeClip) {
  const activity = clip[9]?.a;
  // Limit the number of windows and keep every delta in one non-surrogate code unit.
  if (
    !activity ||
    clip[1] > 60000 ||
    clip[3].length > 16000 ||
    clip[4].length > 16000
  )
    return;
  const groups = plan(clip);
  if ("linear" in groups || groups.singles.length + groups.shared.length < 24)
    return;
  const p: string[] = [],
    w: string[] = [];
  for (let start = 0; start <= clip[1]; start += WINDOW_MS) {
    const end = start + WINDOW_MS;
    const single = columns(groups.singles, start, end);
    p.push(
      String.fromCharCode(WINDOW_BASE + single.length) +
        single +
        columns(groups.shared, start, end),
    );
    w.push(writers(activity, start, end));
  }
  return { p, w };
}
