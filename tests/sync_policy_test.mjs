import assert from "node:assert/strict";
import {
  boundedHistory, combinedHistory, incomingHistories, publishedHistories
} from "../src/sync/NoteHistory.sys.mjs";
import { canonical, mergeRows, same } from "../src/sync/SyncMerge.sys.mjs";

const version = (body, time = 1) => ({ title: "Draft", body, time });
const a = version("a"), b = version("b"), newer = version("a", 2);
assert.deepEqual(combinedHistory([a], [b, newer]), [newer, b]);
assert.deepEqual(combinedHistory([b], [a]), [a, b]);
assert.deepEqual(combinedHistory([a], [b]), [a, b]);
assert.equal(combinedHistory([], Array.from({ length: 35 }, (_, i) => version(String(i)))).length, 30);
const large = version("x".repeat(2_000_001));
assert.deepEqual(boundedHistory([large, a]), [large]);

const rows = new Map([
  ["space/shared", { data: {} }],
  ["space/private", { data: { localOnly: true } }],
  ["note/a", { data: { id: "a", space: "shared" } }],
  ["note/b", { data: { id: "b", space: "shared" } }],
  ["note/file", { data: { id: "file", space: "shared", asset: {} } }],
  ["note/local", { data: { id: "local", space: "private" } }],
  ["note/deleted", { data: null }]
]);
const excluded = ["local", "file", "deleted", "absent"].map(id => [id, [a]]);
assert.equal(incomingHistories(rows, [{}]).size, 0);
const incoming = incomingHistories(rows, [{ histories: [
  ...excluded, null, ["a", [null, version("bad", -1), { ...a, extra: true }]]
] }]);
assert.deepEqual([...incoming], [["a", [a]]]);

const unicode = version("🎨");
const merged = new Map([...excluded, ["b", [b]], ["a", [unicode, newer]]]);
const latest = [["a", [unicode]], ["b", [b]]];
// The existing wire budget reserves an extra byte per note pair.
const cost = Buffer.byteLength(JSON.stringify(latest)) - 1 + latest.length;
assert.deepEqual(publishedHistories(rows, merged, cost), latest);
assert.deepEqual(publishedHistories(rows, merged, cost - 1), [["a", [unicode, newer]]]);
assert.deepEqual(publishedHistories(rows, merged, 0), []);
assert.deepEqual(publishedHistories(rows, merged, Infinity), [["a", [unicode, newer]], ["b", [b]]]);
assert.deepEqual(publishedHistories(rows, new Map([["a", [large, a]]]), 100), [["a", [a]]]);

const one = "1".repeat(36), two = "2".repeat(36);
const local = { data: { title: "local" }, clock: { [one]: 1 } };
const peer = { data: { title: "peer" }, clock: { [two]: 1 } };
const pages = new Map([["page/p", local]]);
let reviews = 0;
mergeRows(pages, [["page/p", peer]], new Set(), (key, own, remote, clock) => {
  reviews++;
  assert.equal(key, "page/p");
  assert.equal(own, local);
  assert.equal(remote, peer);
  assert.deepEqual(clock, { [one]: 1, [two]: 1 });
  return { data: own.data, clock };
});
assert.equal(reviews, 1);
mergeRows(pages, [["page/p", peer]], new Set(), assert.fail);
assert.equal(pages.get("page/p").data, local.data);
assert.throws(() => mergeRows(pages, [["page/p", { clock: { bad: 0 } }]], new Set()), /Invalid sync revision/);
assert.equal(same({ a: 1, b: undefined }, { a: 1 }), true);
assert.equal(canonical({ b, a }), canonical({ a, b }));
console.log("PASS history eligibility, deterministic revision selection, UTF-8 budgets and review routing");
