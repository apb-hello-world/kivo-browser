import assert from "node:assert/strict";
import {
  standard, bindings, encodeRecord, localRows, numericRefs, covers
} from "../src/sync/ContainerSync.sys.mjs";

const business = "3ab840ed-9e2b-41b5-ab9e-b0fb3690865a";
const ads = "aecf64e5-9e2b-41b5-ab9e-b0fb3690865b";
const desktop = bindings([[6, business], [7, ads]]);
const laptop = bindings([[7, business], [6, ads]]);
const source = new Map([
  ["space/w", { context: 6 }],
  ["flow/f", { parent: "w", item: {} }],
  ["page/a", { parent: "f", item: { context: 6 } }],
  ["page/b", { parent: "f", item: { context: 6, containerOverride: true } }],
  ["page/c", { parent: "f", item: { context: 0, containerOverride: true } }],
  ["page/d", { parent: "f", item: { context: 7 } }],
  ["event/e", { before: { spaces: [{ context: 6 }], rows: [{ context: 0 }] },
    closed: [{ context: 7, title: "context: 7" }] }]
]);
const rows = new Map([...source].map(([key, value]) =>
  [key, {data: encodeRecord(key, value, n => desktop.byLocal.get(n), source)}]));
for (const id of [business, ads])
  rows.set("container/" + id, { data: { id, name: "Same", icon: "circle", color: "blue" } });
const decode = (data = rows, map = laptop) => localRows(data, id => map.byID.get(id));
assert.deepEqual(rows.get("page/a").data.item, {});
assert.equal(rows.get("page/b").data.item.containerId, business);
assert.equal(rows.get("page/c").data.item.containerId, standard);
assert.equal(decode().get("page/a").data.item.context, 7);
rows.get("flow/f").data.item.containerId = ads;
const local = decode();
assert.deepEqual(["a", "b", "c", "d"].map(id => local.get("page/" + id).data.item.context), [6, 7, 0, 6]);
assert.equal(local.get("page/d").data.item.containerOverride, true);
assert.deepEqual(local.get("event/e").data, {
  before: { spaces: [{ context: 7 }], rows: [{ context: 0 }] },
  closed: [{ context: 6, title: "context: 7" }]
});
assert.deepEqual([...numericRefs("event/e", source.get("event/e"))], [6, 7]);
assert.equal(JSON.stringify([...rows]).includes('"context":'), false);
assert.throws(() => bindings([[1, standard]]));
assert.throws(() => bindings([[1, ads], [1, business]]));
assert.throws(() => bindings([[1, ads], [2, ads]]));
assert.throws(() => decode(rows, bindings([])));
const missing = new Map(rows);
missing.delete("container/" + ads);
assert.throws(() => decode(missing));
for (const item of [{context: 0}, {userContextId: 7}, {containerId: ads}, {containerOverride: true}])
  assert.throws(() => decode(new Map(rows).set("page/b", {data: {parent: "f", item}})));
assert.equal(covers({clock: {a: 3}}, {clock: {a: 2}}), true);
assert.equal(covers({clock: {a: 3}}, {clock: {a: 2, b: 1}}), false);
console.log("PASS portable containers, inheritance, history and missing or conflicting mappings");
