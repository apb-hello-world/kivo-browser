// Replica values are plain JSON. Keep the ordering stable for decision
// tokens and concurrent drafts, regardless of property insertion order.
const deviceId = /^[a-f0-9-]{36}$/;

export function canonical(value) {
  return JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  });
}

// Avoid sorted copies on the common equality path. Optional undefined
// fields disappear during serialization and compare equal to missing fields.
export function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!same(a[i], b[i])) return false;
    }
    return true;
  }
  if (Array.isArray(b)) return false;
  for (const key of Object.keys(a)) {
    if (!same(a[key], Object.hasOwn(b, key) ? b[key] : undefined)) return false;
  }
  for (const key of Object.keys(b)) {
    if (!Object.hasOwn(a, key) && b[key] !== undefined) return false;
  }
  return true;
}

function fail(message) {
  throw Object.assign(Error(message), { notice: message });
}

function covers(a, b) {
  return Object.entries(b).every(([id, revision]) => (a[id] || 0) >= revision);
}

function union(a, b) {
  const clock = { ...a };
  for (const [id, revision] of Object.entries(b)) {
    if (!deviceId.test(id) || !Number.isSafeInteger(revision) || revision < 1) {
      fail("Invalid sync revision.");
    }
    clock[id] = Math.max(clock[id] || 0, revision);
  }
  return clock;
}

// A merged clock can include other writers. Use the draft's writer for
// its copy ID so a third device cannot overwrite a sibling's draft.
function preserveDraft(rows, key, first, last, clock, conflicts) {
  const newer = Object.entries(last.clock).sort().find(
    ([id, revision]) => revision > (first.clock[id] || 0)
  );
  if (!newer) fail("Duplicate profile identity. Connect a fresh profile.");

  const suffix = deviceId.test(last.writer) && Object.hasOwn(last.clock, last.writer)
    ? [last.writer, last.clock[last.writer]] : newer;
  const note = last.data;
  const copyId = note.id.slice(0, 36) + "-" + suffix.join("-");
  if (!rows.has("note/" + copyId)) {
    rows.set("note/" + copyId, {
      ...last,
      clock,
      conflictOf: key,
      displaced: true,
      data: {
        ...note,
        id: copyId,
        title: (note.title || "Untitled note") + " (conflict copy)",
        x: note.x + 32,
        y: note.y + 32
      }
    });
  }
  conflicts.add(copyId);
}

// Apply one replica in order. The caller owns interactive decisions and
// creation of any additional page or bookmark requested during review.
export function mergeRows(rows, other, conflicts, review) {
  for (const [key, incoming] of other) {
    const own = rows.get(key);
    const clock = union(own?.clock, incoming.clock);
    if (!own) {
      rows.set(key, incoming);
      continue;
    }
    const localCovers = covers(own.clock, incoming.clock);
    const remoteCovers = covers(incoming.clock, own.clock);
    if (localCovers !== remoteCovers) {
      if (remoteCovers) rows.set(key, incoming);
      continue;
    }
    if (same(own.data, incoming.data)) {
      rows.set(key, { ...own, clock });
      continue;
    }

    // Only the payload determines the winning note. Intermediate merges
    // can change a clock without changing the draft.
    if (key.startsWith("note/") && own.data && incoming.data) {
      const localFirst = canonical(own.data) < canonical(incoming.data);
      const [first, last] = localFirst ? [own, incoming] : [incoming, own];
      preserveDraft(rows, key, first, last, clock, conflicts);
      rows.set(key, { ...first, clock });
    } else if (/^(order|event|bend)\//.test(key)) {
      const first = canonical(own) < canonical(incoming) ? own : incoming;
      rows.set(key, { ...first, clock });
    } else {
      rows.set(key, review(key, own, incoming, clock));
    }
  }
}
