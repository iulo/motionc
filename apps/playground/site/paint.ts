import type { IR, sample } from "@motionc/compiler";
type Context = CanvasRenderingContext2D;
type Pose = ReturnType<typeof sample>;
const tau = 2 * Math.PI;

// The same artwork and coordinates are used for both samplers.
function bloom(c: Context) {
  const colors = [
    "#74ffe1",
    "#6be9ff",
    "#558bff",
    "#8562ff",
    "#d091ff",
    "#8798ff",
    "#74ffe1",
  ];
  for (let i = 0; i < 18; i++) {
    c.save();
    c.rotate((i * tau) / 18);
    const fill = c.createLinearGradient(-12, 0, 24, -76);
    fill.addColorStop(0, "#29206580");
    fill.addColorStop(0.5, colors[(i + 4) % 6] + "95");
    fill.addColorStop(1, colors[Math.floor(i / 3)]);
    c.fillStyle = fill;
    c.beginPath();
    c.moveTo(0, -19);
    c.bezierCurveTo(-25, -40, -26, -74, -6, -77);
    c.bezierCurveTo(16, -81, 40, -46, 12, -17);
    c.bezierCurveTo(12, -46, 5, -61, -6, -61);
    c.bezierCurveTo(-14, -59, -11, -38, 0, -19);
    c.fill();
    c.strokeStyle = colors[Math.floor(i / 3)] + "ce";
    c.lineWidth = 0.65;
    c.stroke();
    c.restore();
  }
}
function art(c: Context, name: string, frame: number) {
  if (name === "spin") return bloom(c);
  if (name === "stat") {
    c.fillStyle = "#252c48";
    c.beginPath();
    c.roundRect(-136, -68, 272, 136, 22);
    c.fill();
    c.fillStyle = "#aebaf8";
    c.font = "18px system-ui";
    c.fillText("Engagement", -110, -24);
    c.fillStyle = "#fff";
    c.font = "bold 42px system-ui";
    c.fillText("18,420", -110, 32);
    c.fillStyle = "#94f2d1";
    c.font = "bold 23px system-ui";
    c.fillText("↗ 24%", 33, 27);
    return;
  }
  if (name === "fade") {
    c.fillStyle = "#9ef8d8";
    c.beginPath();
    c.roundRect(-130, -40, 260, 80, 40);
    c.fill();
    c.fillStyle = "#12342e";
    c.font = "bold 24px system-ui";
    c.fillText("✓   Saved changes", -104, 8);
    return;
  }
  const g = c.createLinearGradient(-45, -45, 40, 40);
  g.addColorStop(0, "#a4ffec");
  g.addColorStop(1, "#8490ff");
  c.fillStyle = g;
  c.beginPath();
  c.roundRect(-48, -48, 96, 96, 25);
  c.fill();
  c.fillStyle = "#1a2146";
  c.font = "bold 32px system-ui";
  c.textAlign = "center";
  c.fillText(name === "slide" ? "→" : String(frame), 0, 11);
}
export function renderer(ir: IR, name: string) {
  // Imported layers have no artwork. Fit the key ranges on a grid of proxies.
  const columns = Math.ceil(Math.sqrt(ir.layers.length)),
    rows = Math.ceil(ir.layers.length / columns);
  const tiles = ir.layers.map(({ channels }, i) => {
    const range = (key: keyof typeof channels, fallback: number) => {
      let min = Infinity,
        max = -Infinity;
      for (const [, v] of ir.tracks[channels[key] ?? -1] ?? [[0, fallback]]) {
        min = Math.min(min, v);
        max = Math.max(max, v);
      }
      return {
        mid: (min + max) / 2,
        span: max - min,
        size: Math.max(Math.abs(min), Math.abs(max)),
      };
    };
    const x = range("x", 0),
      y = range("y", 0);
    const d =
      136 * Math.max(range("scaleX", 1).size, range("scaleY", 1).size, 0.01);
    const unit =
      name === "custom"
        ? Math.min(420 / columns / (x.span + d), 300 / rows / (y.span + d))
        : 1;
    return {
      x: 240 + (((i % columns) + 0.5) / columns - 0.5) * 440 - x.mid * unit,
      y:
        212 +
        ((Math.floor(i / columns) + 0.5) / rows - 0.5) * 320 -
        y.mid * unit,
      unit,
    };
  });
  return (c: Context, pose: Pose) => {
    c.clearRect(0, 0, 480, 400);
    if (name === "slide") {
      c.beginPath();
      c.roundRect(118, 150, 244, 124, 38);
      c.fillStyle = "#272c44";
      c.fill();
    }
    for (const [i, { values: v }] of pose.entries()) {
      const tile = tiles[i];
      c.save();
      c.translate(
        tile.x + (v.x ?? 0) * tile.unit,
        tile.y + (v.y ?? 0) * tile.unit,
      );
      c.rotate(((v.rotation ?? 0) * Math.PI) / 180);
      c.scale((v.scaleX ?? 1) * tile.unit, (v.scaleY ?? 1) * tile.unit);
      c.globalAlpha = Math.min(1, Math.max(0, v.opacity ?? 1));
      art(c, name, v.frame ?? i + 1);
      c.restore();
    }
  };
}
