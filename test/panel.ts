import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mountPanel } from "../examples/bindings/panel.ts";
import { bindUI } from "@motionc/cli";
import design from "../examples/bindings/add.json" with { type: "json" };
import targets from "../examples/bindings/panel-targets.json" with { type: "json" };
const result = bindUI(design, "figma", targets);
assert.ok(result.clip);
const clip = result.clip;
const mount = (
  panel: ReturnType<typeof fixture>,
  options?: { reducedMotion?: boolean },
) => mountPanel(panel, clip, options);

function fixture() {
  const events = new EventEmitter();
  let now = 4000;
  return Object.assign(events, {
    now: () => now,
    at: (elapsed: number) => events.emit("tick", (now = 4000 + elapsed)),
    bagIcon: { rotation: 0.4, sx: 0.8, sy: 2 },
    itemCount: { sx: 2, sy: 3, text: "0" },
    confirmation: { dy: 8, alpha: 0.6 },
  });
}

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);
}

test("add plays design keys relative to panel clock and renderer baselines", () => {
  const p = fixture();
  const dispose = mount(p);
  p.emit("add");
  assert.equal(p.itemCount.text, "1");
  assert.deepEqual(p.confirmation, { dy: 18, alpha: 0 });
  p.at(90);
  assert.equal(p.itemCount.sx, 2);
  p.at(140);
  near(p.bagIcon.rotation, 0.4 - Math.PI / 10);
  near(p.bagIcon.sx, 0.8 * 1.18);
  near(p.bagIcon.sy, 2 * 1.18);
  p.at(180);
  near(p.confirmation.alpha, 0.6);
  p.at(240);
  assert.deepEqual(p.itemCount, { sx: 3, sy: 4.5, text: "1" });
  near(p.confirmation.dy, 8);
  p.at(270);
  near(p.bagIcon.rotation, 0.4 + Math.PI / 20);
  p.at(440);
  assert.deepEqual(p.bagIcon, fixture().bagIcon);
  p.at(930);
  assert.equal(p.confirmation.alpha, 0.6);
  p.at(1200);
  assert.equal(p.listenerCount("tick"), 0);
  assert.deepEqual(p.confirmation, { dy: 2, alpha: 0 });
  dispose();
  assert.deepEqual(p.confirmation, fixture().confirmation);
});

test("reverse sampling reproduces the same pose", () => {
  const p = fixture();
  const dispose = mount(p);
  p.emit("add");
  const pose = () => structuredClone([p.bagIcon, p.itemCount, p.confirmation]);
  p.at(130);
  const key = pose();
  p.at(975);
  p.at(130); // Synthetic backward seek
  assert.deepEqual(pose(), key);
  dispose();
});

test("replay resets immediately and teardown removes only owned effects", () => {
  const p = fixture();
  p.confirmation.alpha = 0;
  const dispose = mount(p);
  p.emit("add");
  p.at(200);
  near(p.confirmation.alpha, 1);
  p.emit("add");
  assert.equal(p.listenerCount("tick"), 1);
  assert.deepEqual(p.confirmation, { dy: 18, alpha: 0 });
  assert.deepEqual(p.itemCount, { sx: 2, sy: 3, text: "2" });
  p.at(340);
  near(p.bagIcon.rotation, 0.4 - Math.PI / 10);
  Object.assign(p.bagIcon, { tint: "red" });
  dispose();
  assert.equal(p.listenerCount("tick"), 0);
  assert.equal(p.listenerCount("add"), 0);
  p.emit("add");
  assert.deepEqual(p.bagIcon, { ...fixture().bagIcon, tint: "red" });
  assert.deepEqual(p.confirmation, { dy: 8, alpha: 0 });
  assert.deepEqual(p.itemCount, { sx: 2, sy: 3, text: "2" });
});

test("instances are independent and a delayed tick finishes playback", () => {
  const p = fixture(),
    other = fixture();
  const dispose = mount(p),
    stopOther = mount(other);
  p.emit("add");
  p.at(140);
  other.emit("add");
  other.at(2500);
  assert.equal(other.listenerCount("tick"), 0);
  assert.equal(other.confirmation.alpha, 0);
  near(p.bagIcon.rotation, 0.4 - Math.PI / 10);
  dispose();
  stopOther();
});

test("reduced motion keeps one increment per add with no visual writes", () => {
  const p = fixture();
  const dispose = mount(p, { reducedMotion: true });
  p.emit("add");
  assert.equal(p.itemCount.text, "1");
  p.emit("add");
  assert.equal(p.listenerCount("tick"), 0);
  assert.deepEqual(p.itemCount, { ...fixture().itemCount, text: "2" });
  assert.deepEqual(p.bagIcon, fixture().bagIcon);
  assert.deepEqual(p.confirmation, fixture().confirmation);
  dispose();
});

test("missing refs fail before adding listeners", () => {
  for (const target of ["bagIcon", "itemCount", "confirmation"]) {
    const p = fixture();
    Reflect.deleteProperty(p, target);
    assert.throws(() => mount(p), new RegExp(target));
    assert.equal(p.listenerCount("add"), 0);
    assert.equal(p.listenerCount("tick"), 0);
  }
});
