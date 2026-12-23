// Revision selection has no access to files, the current profile or the
// network. The store reads and writes revisions on its serialized queue.
const maxVersions = 30;
const maxCharacters = 2_000_000;
const maxPublishedBytes = 8 * 1024 * 1024;

export function boundedHistory(rows) {
  let size = 0;
  return rows.slice(0, maxVersions).filter((row, index) => {
    size += row.body.length + row.title.length;
    return index === 0 || size <= maxCharacters;
  });
}

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function combinedHistory(local, remote) {
  const seen = new Set();
  const rows = [];
  const newestFirst = [...local, ...remote].sort((a, b) =>
    b.time - a.time || compareText(a.title, b.title) || compareText(a.body, b.body)
  );
  for (const row of newestFirst) {
    const key = JSON.stringify([row.title, row.body]);
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(row);
    if (rows.length === maxVersions) break;
  }
  return boundedHistory(rows);
}

function sharedNote(rows, id) {
  const note = rows.get("note/" + id)?.data;
  const space = note && rows.get("space/" + note.space)?.data;
  return note?.id === id && !note.asset && space && !space.localOnly;
}

export function incomingHistories(rows, replicas) {
  const incoming = new Map();
  for (const replica of replicas) {
    // Older clients omit histories entirely.
    if (!Array.isArray(replica.histories)) continue;
    for (const pair of replica.histories) {
      if (!Array.isArray(pair)) continue;
      const [id, versions] = pair;
      if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) continue;
      if (!Array.isArray(versions) || !sharedNote(rows, id)) continue;
      for (const version of versions.slice(0, maxVersions)) {
        if (!Number.isSafeInteger(version?.time) || version.time < 0) continue;
        const { title, body, time } = version;
        if (typeof title !== "string" || typeof body !== "string") continue;
        if (!incoming.has(id)) incoming.set(id, []);
        incoming.get(id).push({ title, body, time });
      }
    }
  }
  return incoming;
}

export function publishedHistories(rows, merged, room) {
  let budget = Math.min(maxPublishedBytes, room);
  const encoder = new TextEncoder();
  const bytes = value => encoder.encode(JSON.stringify(value)).length;
  const ids = [...merged.keys()].filter(id => sharedNote(rows, id)).sort();
  const output = new Map();

  // Give each note a chance at its latest version before older revisions.
  // Include a comma per revision and the enclosing pair on first use.
  for (let i = 0; i < maxVersions && budget > 0; i++) {
    for (const id of ids) {
      const version = merged.get(id)[i];
      if (!version) continue;
      const cost = bytes(version) + 1 + (output.has(id) ? 0 : bytes(id) + 6);
      if (cost > budget) continue;
      budget -= cost;
      if (!output.has(id)) output.set(id, []);
      output.get(id).push(version);
    }
  }
  return [...output];
}
