import assert from "node:assert/strict";
import {
  entrySide, floatBounds, floatPanel, floatStripHeight, limitPanBatch, mediaFrame,
  paneBounds, panLimits, playerLayout, portAt, reachablePorts
} from "../src/canvas/CanvasGeometry.sys.mjs";

const target = {x: 10, y: 20, w: 100, h: 40};
for (const [x, y, expected] of [
  [0, 40, "left"], [150, 50, "right"], [50, 0, "top"], [80, 70, "bottom"],
  [130, 0, "top"], [220, 15, "right"], [55, 45, null]
]) {
  assert.equal(entrySide(target, {x, y}, {x: 60, y: 40}), expected);
}

for (const area of [
  {left: -2560, top: -280, width: 2560, height: 1400},
  {left: 0, top: 0, width: 1920, height: 1032},
  {left: 1984, top: 80, width: 1200, height: 1880}
]) {
  for (const scale of [1, 1.25, 1.5, 2]) {
    const {left, top, width, height} = floatBounds(area, scale);
    assert.ok(left * scale >= area.left && (left + width) * scale <= area.left + area.width);
    assert.ok(top * scale >= area.top && (top + height) * scale <= area.top + area.height);
    assert.ok(Math.abs((left + width / 2) * scale - area.left - area.width / 2) <= 1);
    assert.ok(Math.abs((top + height / 2) * scale - area.top - area.height / 2) <= 1);
  }
}

const boxes = [
  { x: -100, y: 20, w: 50, h: 80 },
  { x: 80, y: -40, w: 200, h: 90 }
];
assert.deepEqual(panLimits(boxes, 200, 100, 10), {
  left: -290, right: 270, top: -130, bottom: 90
});
const batch = { x: 0, y: 0, minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity };
for (const [x, y] of [[-50, 0], [255, 0], [260, 0], [0, -80], [0, 150]]) {
  limitPanBatch(batch, { x, y, w: 20, h: 30 }, 200, 100, 10);
}
assert.deepEqual(batch, { x: 0, y: 0, minX: -30, maxX: 55, minY: -50, maxY: 50 });

const pages = ["left", "middle", "right"];
const weights = new Map([["middle", 2]]);
for (const width of [311, 512, 1137.5]) {
  let edge = 0;
  for (const page of pages) {
    const live = paneBounds(width, pages, page, weights, true);
    const sleeping = paneBounds(width, pages, page, weights, false);
    assert.equal(live.left, edge);
    assert.equal(live.left, Math.round(sleeping.left));
    edge += live.width;
    assert.equal(edge, Math.round(sleeping.left + sleeping.width));
    assert.equal(live.right, Math.round(width - edge));
  }
  assert.equal(edge, Math.round(width));
}

const tile = { x: 2.6, y: -3.4, w: 587, h: 473 };
for (const zoom of [.35, .48, .63, .84, 1]) {
  const panel = floatPanel(tile, -4.7, 9.4, zoom);
  const top = 9 + Math.round(tile.y * zoom);
  const left = -5 + Math.round(tile.x * zoom);
  assert.equal(Math.round(panel.x * zoom), left + 2);
  assert.equal(Math.round(panel.y * zoom), top + floatStripHeight(zoom));
  assert.equal(Math.round((panel.x + panel.w) * zoom), left + Math.round(tile.w * zoom) - 2);
  assert.equal(Math.round((panel.y + panel.h) * zoom), top + Math.round(tile.h * zoom) - 2);
}

const small = { w: 100, h: 90 };
assert.equal(mediaFrame(small, 1, 2).small, true);
assert.equal(mediaFrame({ ...small, frameless: true }, 1, 2).small, false);
assert.equal(mediaFrame({ w: 99, h: 500 }, 1, 2).small, true);
assert.equal(mediaFrame({ w: 1500, h: 1400 }, .1, 2).small, false);
const view = { x: 0, y: 0, zoom: 1 };
const viewport = { width: 800, height: 600 };
const player = box => playerLayout(box, view, viewport, 44, false);
assert.equal(player(tile).position, "inside");
assert.deepEqual(player({ ...small, x: -20, y: 0 }), {
  compact: true, width: 244, shift: 92, position: "below"
});
assert.equal(player({ ...small, x: 790, y: 500 }).position, "above");
// Compare cached port ranges with a direct segment test, including exact
// clearance boundaries, blocked midpoints and overlapping cards.
const card = { x: 0, y: 0, w: 100, h: 80 };
const blocks = [
  { x: 120, y: 36, w: 40, h: 10 },
  { x: -50, y: 10, w: 20, h: 60 },
  { x: 32, y: -40, w: 30, h: 20 },
  { x: 72, y: 34, w: 12, h: 120 }
];
for (const vertical of [false, true]) {
  for (const pad of [2, 5, 10, 18]) {
    const ports = reachablePorts(card, vertical, blocks, pad);
    for (let channel = -100; channel <= 200; channel++) {
      const points = vertical ? [40, 60, 20, 72, 8] : [50, 75, 25, 90, 10];
      const first = points.find(p => {
        const [x, y, u, v] = vertical ? [50, p, channel, p] : [p, 40, p, channel];
        return !blocks.some(b => Math.min(x, u) < b.x + b.w + pad && Math.max(x, u) > b.x - pad &&
          Math.min(y, v) < b.y + b.h + pad && Math.max(y, v) > b.y - pad);
      });
      assert.equal(portAt(ports, channel), first ?? null);
    }
  }
}
console.log("PASS viewport limits, pan batches, split edges, Float insets, playback and connector geometry");
