// World coordinates describe the saved layout. Screen coordinates describe
// visible CSS pixels after zoom. These calculations never touch a DOM node.

// The work area is in desktop pixels. Gecko scales window features from
// the opener's CSS coordinates, including negative monitor origins.
export function floatBounds(area, scale) {
  const availableWidth = area.width / scale;
  const availableHeight = area.height / scale;
  const height = Math.max(1, Math.min(Math.round(availableHeight * .75),
    Math.floor((availableWidth - 32) * 9 / 16)));
  const width = Math.min(1600, Math.round(height * 16 / 9));
  return {
    width, height,
    left: Math.round(area.left / scale + (availableWidth - width) / 2),
    top: Math.round(area.top / scale + (availableHeight - height) / 2)
  };
}

export function panLimits(boxes, viewWidth, viewHeight, margin) {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const { x, y, w, h } of boxes) {
    left = Math.min(left, x);
    right = Math.max(right, x + w);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + h);
  }
  return {
    left: left + margin - viewWidth,
    right: right - margin,
    top: top + margin - viewHeight,
    bottom: bottom - margin
  };
}

// A compositor-only pan can continue until an omitted card enters the
// viewport. For each card, one separating axis is enough to bound travel.
export function limitPanBatch(batch, box, viewWidth, viewHeight, pad) {
  const { x, y, w, h } = box;
  if (y + h <= batch.y - pad) {
    batch.minY = Math.max(batch.minY, y + h);
  } else if (y >= batch.y + viewHeight + pad) {
    batch.maxY = Math.min(batch.maxY, y - viewHeight);
  } else if (x + w <= batch.x - pad) {
    batch.minX = Math.max(batch.minX, x + w);
  } else {
    batch.maxX = Math.min(batch.maxX, x - viewWidth);
  }
}

// For a vertical channel the connector leaves each card horizontally.
// Compute how far each candidate port can reach once per search. Touching
// the clearance boundary is allowed. Earlier ports take priority.
export function reachablePorts(card, vertical, obstacles, pad, align = null) {
  const origin = vertical ? card.x + card.w / 2 : card.y + card.h / 2;
  const span = vertical ? card.h : card.w;
  const middle = (vertical ? card.y : card.x) + span / 2;
  const ports = [];
  for (const offset of [0, .25, -.25, .4, -.4]) {
    const candidate = middle + offset * span;
    const point = align ? align(candidate, !vertical, card) : candidate;
    let low = -Infinity, high = Infinity;
    for (const box of obstacles) {
      const across = vertical ? box.y : box.x;
      if (point <= across - pad || point >= across + (vertical ? box.h : box.w) + pad) continue;
      const along = vertical ? box.x : box.y;
      const near = along - pad, far = along + (vertical ? box.w : box.h) + pad;
      if (origin <= near) high = Math.min(high, near);
      else if (origin >= far) low = Math.max(low, far);
      else {
        // The port itself is inside an obstacle.
        low = Infinity;
        break;
      }
    }
    if (low <= origin) ports.push({ point, low, high });
  }
  return ports;
}

export function portAt(ports, channel) {
  for (const { low, high, point } of ports) {
    if (low <= channel && channel <= high) return point;
  }
  return null;
}

// The current sample is inside. On a fast diagonal, both axes can cross
// a boundary in one event. The later crossing is the actual entry edge.
export function entrySide(box, before, inside) {
  let side = null, latest = -1;
  for (const [axis, length, low, high] of [["x", "w", "left", "right"], ["y", "h", "top", "bottom"]]) {
    const p = before[axis], min = box[axis], max = min + box[length];
    if (p >= min && p <= max) continue;
    const time = ((p < min ? min : max) - p) / (inside[axis] - p);
    if (time > latest) {
      side = p < min ? low : high;
      latest = time;
    }
  }
  return side;
}

// Split panes share a boundary. Round the two edges independently for live
// panels. Sleeping placeholders retain fractional positions in world units.
export function paneBounds(width, pages, page, weights, roundEdges) {
  const slot = pages.indexOf(page);
  const weight = tab => weights.get(tab) ?? 1;
  const sum = pages.reduce((total, tab) => total + weight(tab), 0);
  const before = pages.slice(0, slot).reduce((total, tab) => total + weight(tab), 0);
  if (!roundEdges) {
    const unit = width / sum;
    return { left: before * unit, width: unit * weight(page) };
  }
  const left = Math.round(width * before / sum);
  const end = Math.round(width * (before + weight(page)) / sum);
  return {
    slot,
    left,
    width: end - left,
    right: Math.round(width - end),
    percent: Math.round(100 * before / sum)
  };
}

export function floatStripHeight(zoom) {
  return Math.round(Math.max(28, 34 * zoom));
}

// Match the independently rounded scene translation and tile position.
// The live browser sits inside a two-pixel frame below the title strip.
export function floatPanel(box, x, y, zoom) {
  const left = Math.round(x) + Math.round(box.x * zoom);
  const top = Math.round(y) + Math.round(box.y * zoom);
  const strip = floatStripHeight(zoom);
  return {
    x: (left + 2) / zoom,
    y: (top + strip) / zoom,
    w: (Math.round(box.w * zoom) - 4) / zoom,
    h: Math.max(1, Math.round(box.h * zoom) - strip - 2) / zoom
  };
}

export function mediaFrame(note, zoom, inset) {
  const bar = Math.min(44, Math.max(24, 44 * zoom), note.h * zoom * .32);
  const width = (note.w - 2 * inset) * zoom;
  const height = (note.h - 2 * inset) * zoom - (note.frameless ? 0 : bar);
  return {
    bar,
    label: Math.min(16, Math.max(12, 16 * zoom), bar * .52),
    small: width < 96 || height < 64,
    tools: width >= 132 && bar >= 21
  };
}

// Keep playback controls inside the viewport even on narrow or partly
// offscreen cards. CSS centers the controls before applying the shift.
export function playerLayout(note, view, viewport, bar, gif) {
  const { zoom } = view;
  const w = note.w * zoom, h = note.h * zoom;
  const x = (note.x - view.x) * zoom, y = (note.y - view.y) * zoom;
  const compact = !gif && w < 378;
  const preferred = gif ? 152 : compact ? 244 : Math.min(560, w - 16);
  const width = Math.min(viewport.width, preferred);
  const center = x + w / 2;
  const shift = Math.max(width / 2, Math.min(viewport.width - width / 2, center)) - center;
  const outside = w < width + 16 || h - (note.frameless ? 0 : bar) < (compact ? 112 : 86);
  const fitsBelow = y + h + (compact ? 78 : 46) <= viewport.height;
  return { compact, width, shift, position: outside ? (fitsBelow ? "below" : "above") : "inside" };
}
