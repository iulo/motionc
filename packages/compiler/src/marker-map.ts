import { z } from "zod";
export const markerMap = z
  .unknown()
  .refine(
    (v) =>
      v !== null && typeof v === "object" && !Object.hasOwn(v, "__proto__"),
    "invalid marker map",
  )
  .pipe(
    z.record(
      z.string().refine((name) => !!name.trim() && name !== "__proto__"),
      z.number(),
    ),
  )
  .refine((m) => Object.keys(m).length > 0);
