// Every draft must survive and converge to the same ID on every replica.
// sync_stress_test.py covers the encrypted folder with actual browser profiles.
const assert = require("node:assert/strict");

function permutations(items) {
  if (!items.length) return [[]];
  return items.flatMap(item =>
    permutations(items.filter(other => other !== item)).map(rest => [item, ...rest])
  );
}

function draft(seed, writer) {
  const id = "a".repeat(36);
  return new Map([["note/" + id, {
    writer,
    clock: { [seed]: 1, [writer]: writer === seed ? 2 : 1 },
    data: { id, x: 0, y: 0, title: "Note", body: writer[0] }
  }]]);
}

function checkSchedule(mergeRows, seed, writers, arrival, publish) {
  const replicas = new Map(writers.map(writer => [writer, draft(seed, writer)]));
  const visible = new Map();

  function receive(writer) {
    for (const peer of arrival) {
      if (visible.has(peer)) mergeRows(replicas.get(writer), visible.get(peer), new Set());
    }
  }

  // Each writer reads before publishing. Then everyone sees the whole set.
  for (const writer of publish) {
    receive(writer);
    visible.set(writer, replicas.get(writer));
  }
  for (const writer of publish) receive(writer);

  const expected = writers.map(writer => writer[0]).sort();
  let first;
  for (const replica of replicas.values()) {
    const entries = [...replica].map(([key, row]) => [key, row.data.body]).sort();
    assert.deepEqual(entries.map(([, body]) => body).sort(), expected, "Lost or duplicated draft");
    if (first) assert.deepEqual(entries, first, "Different draft IDs across replicas");
    first = entries;
  }
}

async function main() {
  const { mergeRows } = await import("../src/sync/SyncMerge.sys.mjs");
  let count = 0;
  for (const size of [3, 4]) {
    const writers = Array.from({ length: size }, (_, i) => String(i + 1).repeat(36));
    const orders = permutations(writers);
    for (const seed of writers) {
      for (const arrival of orders) {
        for (const publish of orders) {
          try {
            checkSchedule(mergeRows, seed, writers, arrival, publish);
          } catch (error) {
            console.error({ seed, arrival, publish });
            throw error;
          }
          count++;
        }
      }
    }
  }
  assert.equal(count, 2412);
  console.log("PASS", count, "merge schedules");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
