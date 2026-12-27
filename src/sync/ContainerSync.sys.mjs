// A Firefox userContextId is meaningful only in its original profile.
// This UUID also denotes the default store on iOS. A missing override inherits.
export const standard = "543de260-bf67-4595-adcd-1b7761ca6f47";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const mapped = /^(space|flow|page|event)\//;
const invalid = "Invalid container assignment. Sync paused without opening any pages.";
function check(ok, notice = invalid) {
  if (!ok) throw Object.assign(Error(notice), { notice });
}

export function bindings(entries) {
  const byLocal = new Map([[0, standard]]);
  const byID = new Map([[standard, 0]]);
  function bind(local, id) {
    check(Number.isSafeInteger(local) && local > 0 && typeof id === "string" && uuid.test(id) &&
      !byLocal.has(local) && !byID.has(id));
    byLocal.set(local, id);
    byID.set(id, local);
  }
  check(Array.isArray(entries));
  for (const entry of entries) {
    check(Array.isArray(entry) && entry.length === 2);
    bind(...entry);
  }
  return { byLocal, byID, bind, save: () => [...byLocal].slice(1) };
}

// Include nested restore points and closed pages in Card History. Never inspect
// note bodies, URLs, titles or arbitrary strings for container assignments.
function walk(value, visit) {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(x => walk(x, visit));
  const out = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, visit)]));
  visit(out);
  return out;
}

export function numericRefs(key, data) {
  const refs = new Set();
  if (mapped.test(key)) walk(data, item => {
    check(!Object.hasOwn(item, "containerId") && !Object.hasOwn(item, "userContextId"));
    if (item.context == null) return;
    check(Number.isSafeInteger(item.context) && item.context >= 0);
    if (item.context) refs.add(item.context);
  });
  check(!key.startsWith("container/"));
  return refs;
}

export function encodeRecord(key, data, lookup, source) {
  if (!data || !mapped.test(key)) return data;
  const copy = walk(data, item => {
    check(!Object.hasOwn(item, "containerId") && !Object.hasOwn(item, "userContextId"));
    if (item.context != null) item.containerId = lookup(item.context);
    delete item.context;
  });
  if (key.startsWith("space/")) copy.containerId ??= standard;
  if (key.startsWith("page/")) {
    const flow = source.get("flow/" + data.parent);
    const space = source.get("space/" + flow?.parent);
    const base = flow?.item.context ?? space?.context ?? 0;
    // Older individually reopened cards can predate the explicit override bit.
    if (data.item.containerOverride === true || (data.item.context ?? 0) !== base) {
      copy.item.containerOverride = true;
      copy.item.containerId ??= standard;
    } else {
      delete copy.item.containerId;
      delete copy.item.containerOverride;
    }
  }
  return copy;
}

export function catalogEntry(key, v) {
  check(v && typeof v.id === "string" && uuid.test(v.id) && v.id !== standard &&
    key === "container/" + v.id && typeof v.name === "string" && v.name.trim() &&
    v.name.length <= 256 && !/[\u0000-\u001f\u007f]/.test(v.name) &&
    [v.icon, v.color].every(x => typeof x === "string" && x.length <= 64));
  return v;
}

// Decode a separate view for SQLite. Never mutate cached replicas or clocks.
export function localRows(rows, lookup) {
  const local = new Map();
  for (const [key, row] of rows) {
    if (key.startsWith("container/")) {
      if (row.data) catalogEntry(key, row.data);
      continue;
    }
    if (!mapped.test(key) || !row.data) {
      local.set(key, row);
      continue;
    }
    const data = walk(row.data, item => {
      check(!Object.hasOwn(item, "context") && !Object.hasOwn(item, "userContextId"));
      if (!Object.hasOwn(item, "containerId")) return;
      const id = item.containerId;
      check(typeof id === "string" && uuid.test(id));
      if (id !== standard) catalogEntry("container/" + id, rows.get("container/" + id)?.data);
      item.context = lookup(id);
      check(Number.isSafeInteger(item.context) && (id === standard ? item.context === 0 : item.context > 0));
      delete item.containerId;
    });
    if (key.startsWith("space/")) check(data.context != null);
    if (key.startsWith("page/")) check((data.item.context != null) === (data.item.containerOverride === true));
    local.set(key, { ...row, data });
  }
  for (const [key, { data }] of local) {
    if (!key.startsWith("page/") || !data || data.item.containerOverride) continue;
    const flow = local.get("flow/" + data.parent)?.data;
    const space = local.get("space/" + flow?.parent)?.data;
    check(flow && space);
    data.item.context = flow.item.context ?? space.context;
  }
  return local;
}

// An old replica may remain offline indefinitely. Ignore its profile-local
// numbers only when the same revision has already been accounted for.
export function covers(newer, older) {
  const clock = Object.entries(older?.clock || {});
  return !!newer && clock.length > 0 && clock.every(([id, rev]) =>
    Number.isSafeInteger(rev) && rev > 0 && (newer.clock?.[id] || 0) >= rev);
}
