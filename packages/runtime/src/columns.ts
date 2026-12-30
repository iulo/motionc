// Decode only at setup. Keep the captured JSON immutable and share the
// restored columns across all players for the same asset.
export function checkTimes(times: number[]) {
  if (
    !Array.isArray(times) ||
    !times.length ||
    !times.every(
      (t, i) => Number.isFinite(t) && t >= 0 && (!i || t > times[i - 1]),
    )
  )
    throw Error("invalid time dictionary");
}

export function restoreTimes(rows: number[][], times: number[], delta = false) {
  return rows.map((row) => {
    let index = 0;
    return row.map((i) => {
      index = delta ? index + i : i;
      if (!Number.isSafeInteger(i) || i < 0 || index >= times.length)
        throw Error("invalid time index");
      return times[index];
    });
  });
}

export function restoreValues(q: number[], s: number, u: number) {
  if (
    !Array.isArray(q) ||
    !Number.isSafeInteger(s) ||
    s <= 0 ||
    !Number.isSafeInteger(u) ||
    u <= 0
  )
    throw Error("invalid scaled row");
  return q.map((n) => {
    if (!Number.isSafeInteger(n)) throw Error("invalid scaled integer");
    return Math.fround(n / s) / u;
  });
}
