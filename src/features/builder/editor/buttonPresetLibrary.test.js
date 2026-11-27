import assert from "node:assert/strict";
import test from "node:test";
import {
  BUTTON_PRESET_EVENT, BUTTON_PRESET_STORAGE_KEY,
  captureButtonPresetStyle, deleteButtonPreset, readButtonPresets,
  saveButtonPreset, validateButtonPreset,
} from "./buttonPresetLibrary.js";

const action = (changes = {}) => ({ label: "Comenzar", href: "#", ...changes });
const preset = (id = "legacy-1", changes = {}) => ({ id, name: "Mi botón", style: action(), ...changes });
const library = (count) => Array.from({ length: count }, (_, index) => preset(`legacy-${index}`));

function memoryStorage(initial = null) {
  let raw = initial;
  const calls = [];
  return {
    calls,
    get raw() { return raw; },
    set raw(value) { raw = value; },
    getItem(key) { assert.equal(key, BUTTON_PRESET_STORAGE_KEY); calls.push("read"); return raw; },
    setItem(key, value) { assert.equal(key, BUTTON_PRESET_STORAGE_KEY); calls.push("write"); raw = value; },
  };
}

function save(storage, extra = {}) {
  return saveButtonPreset({ storage, name: " Nuevo ", style: action(), createId: () => "new-id", ...extra });
}

const writes = (storage) => storage.calls.filter((call) => call === "write").length;

test("uses the legacy key and same-window event without changing the storage envelope", () => {
  assert.equal(BUTTON_PRESET_STORAGE_KEY, "orvesen.builder.buttonStyles.v1");
  assert.equal(BUTTON_PRESET_EVENT, "orvesen-button-library-updated");
  const storage = memoryStorage();
  const result = save(storage);
  assert.equal(result.ok, true);
  assert.deepEqual(JSON.parse(storage.raw), [{ id: "new-id", name: "Nuevo", style: action() }]);
});

test("reading a missing key is empty and never writes or invents a storage value", () => {
  const storage = memoryStorage();
  assert.deepEqual(readButtonPresets({ storage }), { ok: true, presets: [], raw: null });
  assert.equal(storage.raw, null);
  assert.equal(writes(storage), 0);
});

test("read preserves legacy values, long and duplicate names, order and metadata extensions", () => {
  const records = [
    preset("a", { name: " Nombre ".repeat(90), metadata: { source: "legacy", future: [1, null, false] } }),
    preset("b", { name: " Nombre ".repeat(90) }),
  ];
  const storage = memoryStorage(JSON.stringify(records, null, 2));
  const before = storage.raw;
  const result = readButtonPresets({ storage });
  assert.equal(result.ok, true);
  assert.deepEqual(result.presets, records);
  assert.equal(result.raw, before);
  assert.equal(storage.raw, before);
  assert.equal(writes(storage), 0);
});

test("canonical validation accepts all variants and legacy tokens absent from the UI choices", () => {
  for (const variant of ["primary", "secondary", "outline", "ghost", "gradient", "glass", "soft", "elevated"]) {
    assert.equal(validateButtonPreset(preset("id", { style: action({ variant, background: "muted", text_color: "brand_custom", border_color: "muted" }) })), true);
  }
  for (const background of ["gradient_soft_light", "gradient_aurora", "gradient_gold_dusk", "gradient_graphite"]) {
    assert.equal(validateButtonPreset(preset("id", { style: action({ background }) })), true);
  }
});

test("canonical validation keeps default hash links and safe V1 destinations", () => {
  for (const href of ["#", "#seccion", "https://example.com/path", "mailto:legacy", "tel:+12 34"]) {
    assert.equal(validateButtonPreset(preset("id", { style: action({ href }) })), true);
  }
});

test("invalid style fields, enums, colors, labels and unsafe URLs are rejected", () => {
  for (const style of [
    action({ surprise: true }), action({ variant: "unknown" }), action({ size: "xl" }),
    action({ background: "#ffffff" }), action({ label: "" }), action({ label: "x".repeat(81) }),
    action({ href: "javascript:alert(1)" }), action({ href: "http://example.com" }),
    action({ href: "https://example.com/\u0000" }), action({ href: "x".repeat(2049) }),
  ]) assert.equal(validateButtonPreset(preset("id", { style })), false);
  for (const value of [null, [], {}, preset(""), preset("x", { name: " " }), preset("x", { style: null })]) {
    assert.equal(validateButtonPreset(value), false);
  }
});

test("cancelled name causes no storage access, ID creation, confirmation or notification", () => {
  const forbidden = () => { throw new Error("must not be called"); };
  const result = saveButtonPreset({ storage: forbidden, name: null, createId: forbidden, confirmReplace: forbidden, notify: forbidden });
  assert.equal(result.cancelled, true);
  assert.equal(result.persisted, false);
});

test("blank and non-string names fail before reading or writing storage", () => {
  for (const name of ["", " \t\n ", undefined, 42, {}, []]) {
    const storage = memoryStorage("preserve me");
    const result = save(storage, { name });
    assert.equal(result.code, "invalid_name");
    assert.deepEqual(storage.calls, []);
    assert.equal(storage.raw, "preserve me");
  }
});

test("invalid new style never reads, overwrites or notifies", () => {
  const storage = memoryStorage("preserve me");
  let notifications = 0;
  const result = save(storage, { style: action({ href: "javascript:void(0)" }), notify: () => notifications++ });
  assert.equal(result.code, "invalid_style");
  assert.deepEqual(storage.calls, []);
  assert.equal(notifications, 0);
});

test("storage factory and blocked localStorage getter are handled without exposing exception data", () => {
  const storage = memoryStorage();
  assert.equal(save(() => storage).ok, true);
  const blocked = () => { throw new Error("private exception detail"); };
  for (const result of [readButtonPresets({ storage: blocked }), save(blocked), deleteButtonPreset({ storage: blocked, id: "x" })]) {
    assert.equal(result.code, "storage_unavailable");
    assert.doesNotMatch(result.message, /private exception/);
    assert.equal(result.persisted, false);
  }
  assert.equal(readButtonPresets().code, "storage_unavailable");
});

test("storage read failure prevents both save and delete", () => {
  let writeCount = 0;
  const storage = { getItem() { throw new Error("blocked"); }, setItem() { writeCount++; } };
  assert.equal(save(storage).code, "read_failed");
  assert.equal(deleteButtonPreset({ storage, id: "x" }).code, "read_failed");
  assert.equal(writeCount, 0);
});

test("corrupt JSON, non-arrays and invalid records never become an empty overwritable library", () => {
  for (const raw of ["", "{", "null", "{}", "42", JSON.stringify([preset("good"), null]), JSON.stringify([preset("bad", { style: action({ unexpected: true }) })])]) {
    const storage = memoryStorage(raw);
    let notifications = 0;
    assert.equal(readButtonPresets({ storage }).code, "corrupt_library");
    assert.equal(save(storage, { notify: () => notifications++ }).code, "corrupt_library");
    assert.equal(deleteButtonPreset({ storage, id: "good", notify: () => notifications++ }).code, "corrupt_library");
    assert.equal(storage.raw, raw);
    assert.equal(writes(storage), 0);
    assert.equal(notifications, 0);
  }
});

test("duplicate IDs block the whole library while duplicate names remain compatible", () => {
  const storage = memoryStorage(JSON.stringify([preset("same"), preset("same")]));
  const before = storage.raw;
  assert.equal(save(storage).code, "corrupt_library");
  assert.equal(deleteButtonPreset({ storage, id: "same" }).code, "corrupt_library");
  assert.equal(storage.raw, before);
  assert.equal(writes(storage), 0);
  assert.equal(readButtonPresets({ storage: memoryStorage(JSON.stringify([preset("a"), preset("b")])) }).ok, true);
});

test("39 to 40 prepends exactly one record and preserves every older value", () => {
  const older = library(39);
  older[5].metadata = { retained: true };
  const storage = memoryStorage(JSON.stringify(older));
  const result = save(storage, { confirmReplace: () => { throw new Error("not at limit"); } });
  assert.equal(result.ok, true);
  assert.equal(result.presets.length, 40);
  assert.deepEqual(result.presets.slice(1), older);
  assert.equal(writes(storage), 1);
});

test("40 records require explicit confirmation and cancellation leaves exact raw text unchanged", () => {
  const raw = JSON.stringify(library(40), null, 2);
  const storage = memoryStorage(raw);
  assert.equal(save(storage).code, "confirmation_required");
  let notifications = 0;
  const result = save(storage, { confirmReplace: () => false, notify: () => notifications++ });
  assert.equal(result.cancelled, true);
  assert.equal(storage.raw, raw);
  assert.equal(writes(storage), 0);
  assert.equal(notifications, 0);
});

test("confirmation gets only a copy of the oldest record and evicts exactly that record", () => {
  const older = library(40);
  const storage = memoryStorage(JSON.stringify(older));
  const result = save(storage, { confirmReplace: (oldest) => {
    assert.deepEqual(oldest, older.at(-1));
    oldest.name = "callback mutation";
    return true;
  } });
  assert.equal(result.ok, true);
  assert.deepEqual(result.presets.slice(1), older.slice(0, -1));
  assert.equal(result.presets.length, 40);
});

test("confirmation exception and non-boolean approval cannot evict a record", () => {
  for (const confirmReplace of [() => { throw new Error("dialog failed"); }, () => "yes", () => undefined]) {
    const storage = memoryStorage(JSON.stringify(library(40)));
    const before = storage.raw;
    const result = save(storage, { confirmReplace });
    assert.equal(result.ok, false);
    assert.equal(storage.raw, before);
    assert.equal(writes(storage), 0);
  }
});

test("legacy libraries larger than 40 can be read and explicitly reduced but never silently trimmed", () => {
  const records = library(42);
  const storage = memoryStorage(JSON.stringify(records));
  assert.equal(readButtonPresets({ storage }).presets.length, 42);
  assert.equal(save(storage, { confirmReplace: () => true }).code, "library_over_limit");
  assert.equal(writes(storage), 0);
  const deleted = deleteButtonPreset({ storage, id: records[15].id });
  assert.equal(deleted.ok, true);
  assert.deepEqual(deleted.presets, records.filter((_, index) => index !== 15));
  assert.equal(deleted.presets.length, 41);
});

test("library changes during confirmation abort without replacing the concurrent contents", () => {
  const storage = memoryStorage(JSON.stringify(library(40)));
  const concurrent = JSON.stringify([preset("other-tab")]);
  let notifications = 0;
  const result = save(storage, { confirmReplace: () => { storage.raw = concurrent; return true; }, notify: () => notifications++ });
  assert.equal(result.code, "library_changed");
  assert.equal(storage.raw, concurrent);
  assert.equal(writes(storage), 0);
  assert.equal(notifications, 0);
});

test("a change during ID creation is detected even below the limit", () => {
  const storage = memoryStorage();
  const concurrent = JSON.stringify([preset("concurrent")]);
  const result = save(storage, { createId: () => { storage.raw = concurrent; return "new"; } });
  assert.equal(result.code, "library_changed");
  assert.equal(storage.raw, concurrent);
  assert.equal(writes(storage), 0);
});

test("invalid, repeated and failing IDs do not overwrite the library", () => {
  for (const createId of [() => "", () => "legacy-1", () => 123, () => { throw new Error("id unavailable"); }]) {
    const storage = memoryStorage(JSON.stringify([preset()]));
    const before = storage.raw;
    assert.equal(save(storage, { createId }).ok, false);
    assert.equal(storage.raw, before);
    assert.equal(writes(storage), 0);
  }
});

test("setItem failure does not report success, mutate the visible snapshot or emit an event", () => {
  const older = [preset()];
  const storage = memoryStorage(JSON.stringify(older));
  const before = storage.raw;
  storage.setItem = () => { throw new Error("quota exceeded"); };
  let notifications = 0;
  for (const result of [save(storage, { notify: () => notifications++ }), deleteButtonPreset({ storage, id: older[0].id, notify: () => notifications++ })]) {
    assert.equal(result.ok, false);
    assert.equal(result.persisted, false);
    assert.equal(result.code, "write_failed");
    assert.deepEqual(result.presets, older);
  }
  assert.equal(storage.raw, before);
  assert.equal(notifications, 0);
});

test("notification fires once after persistence for save and explicit delete", () => {
  const storage = memoryStorage();
  const notify = () => { assert.equal(storage.calls.at(-1), "write"); storage.calls.push("notify"); };
  const saved = save(storage, { notify });
  assert.equal(saved.notified, true);
  const deleted = deleteButtonPreset({ storage, id: saved.preset.id, notify });
  assert.equal(deleted.ok, true);
  assert.equal(deleted.notified, true);
  assert.equal(storage.calls.filter((call) => call === "notify").length, 2);
  assert.deepEqual(JSON.parse(storage.raw), []);
});

test("notification failure is distinguished from an already persisted successful change", () => {
  const storage = memoryStorage();
  const result = save(storage, { notify: () => { throw new Error("view unavailable"); } });
  assert.equal(result.ok, true);
  assert.equal(result.persisted, true);
  assert.equal(result.notified, false);
  assert.equal(result.code, "notification_failed");
  assert.deepEqual(JSON.parse(storage.raw), result.presets);
});

test("delete missing or invalid ID cannot accidentally remove another record", () => {
  const storage = memoryStorage(JSON.stringify([preset("keep")]));
  const before = storage.raw;
  assert.equal(deleteButtonPreset({ storage, id: "" }).code, "invalid_id");
  assert.equal(deleteButtonPreset({ storage, id: "missing" }).code, "preset_not_found");
  assert.equal(storage.raw, before);
  assert.equal(writes(storage), 0);
});

test("capture mirrors page defaults, selected action precedence and renderer fallbacks", () => {
  const selected = action({ variant: "outline", background: "gradient_gold_dusk", radius: "pill" });
  const defaults = { variant: "primary", size: "lg", width: "full", radius: "sm", shadow: "soft", border_color: "muted" };
  const result = captureButtonPresetStyle({ action: selected, buttonDefaults: defaults });
  assert.equal(result.ok, true);
  assert.deepEqual(result.style, { ...defaults, ...selected });
  assert.deepEqual(captureButtonPresetStyle({ action: action() }).style, { ...action(), variant: "primary", size: "md", width: "auto" });
  selected.radius = "none";
  defaults.shadow = "medium";
  assert.equal(result.style.radius, "pill");
  assert.equal(result.style.shadow, "soft");
});

test("capture keeps absent radius, border, shadow and color tokens inherited instead of inventing md or pixels", () => {
  const result = captureButtonPresetStyle({ action: action(), buttonDefaults: {} });
  assert.equal(result.ok, true);
  for (const key of ["radius", "border", "shadow", "background", "text_color", "border_color"]) assert.equal(Object.hasOwn(result.style, key), false);
  const inherited = captureButtonPresetStyle({ action: action(), buttonDefaults: { background: "muted", border_color: "brand_legacy" } });
  assert.equal(inherited.style.background, "muted");
  assert.equal(inherited.style.border_color, "brand_legacy");
});

test("capture rejects undefined masking a defined inherited page style that V1 JSON cannot preserve", () => {
  for (const [field, value] of Object.entries({ radius: "pill", shadow: "soft", border: "subtle", background: "muted", text_color: "primary", border_color: "muted" })) {
    const selected = action({ [field]: undefined });
    const defaults = { [field]: value };
    const result = captureButtonPresetStyle({ action: selected, buttonDefaults: defaults });
    assert.equal(result.ok, false, field);
    assert.equal(Object.hasOwn(result, "style"), false);
    assert.match(result.message, /no se puede conservar/);
    assert.equal(Object.hasOwn(selected, field), true);
    assert.equal(selected[field], undefined);
    assert.deepEqual(defaults, { [field]: value });
  }
});

test("explicit undefined uses materialized renderer fallbacks for variant, size and width", () => {
  const result = captureButtonPresetStyle({ action: action({ variant: undefined, size: undefined, width: undefined }), buttonDefaults: { variant: "secondary", size: "lg", width: "full" } });
  assert.equal(result.ok, true);
  assert.deepEqual(result.style, { ...action(), variant: "primary", size: "md", width: "auto" });
});

test("undefined inherited styles are still capturable when they mask no defined page value", () => {
  const absentValues = Object.fromEntries(["radius", "shadow", "border", "background", "text_color", "border_color"].map((field) => [field, undefined]));
  for (const buttonDefaults of [{}, absentValues]) {
    const result = captureButtonPresetStyle({ action: action(absentValues), buttonDefaults });
    assert.equal(result.ok, true);
    assert.deepEqual(result.style, { ...action(), variant: "primary", size: "md", width: "auto" });
  }
});

test("capture excludes document IDs and unrelated design fields without serializing selection objects", () => {
  const result = captureButtonPresetStyle({
    action: { ...action(), id: "document-action", blockId: "document-block", selection: { elementId: "selection" } },
    buttonDefaults: { size: "lg", font_family: "custom", id: "document-style" },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.style, { size: "lg", ...action(), variant: "primary", width: "auto" });
  assert.equal(validateButtonPreset(preset("id", { style: result.style })), true);
});

test("capture rejects invalid selection or incompatible effective page defaults", () => {
  for (const args of [
    {}, { action: [] }, { action: {} }, { action: action({ href: "javascript:void(0)" }) },
    { action: action(), buttonDefaults: null }, { action: action(), buttonDefaults: { radius: "12px" } },
  ]) assert.equal(captureButtonPresetStyle(args).ok, false);
});

test("saving a captured style snapshots values while preserving previously stored records exactly", () => {
  const old = preset("old", { metadata: { version: 5 }, name: " Un nombre heredado " });
  const storage = memoryStorage(JSON.stringify([old]));
  const captured = captureButtonPresetStyle({ action: action({ radius: "lg", text_color: "muted" }) });
  const result = save(storage, { style: captured.style });
  assert.equal(result.ok, true);
  captured.style.radius = "none";
  assert.equal(result.preset.style.radius, "lg");
  assert.deepEqual(JSON.parse(storage.raw)[1], old);
});

// A3.2: raw literals are essential. Constructing Numbers first would hide the
// very precision loss that these fixtures must expose.
const rawMetadata = (json) => `[{"id":"legacy-1","name":"Histórico","style":{"label":"Comenzar","href":"#"},"metadata":${json}}]`;

const riskyNumbers = [
  "1e400", "-1e400", "9007199254740993", "-9007199254740993",
  "9007199254740990.5", "-9007199254740990.5", "0.10000000000000001",
  "1.234567890123456789", "9.007199254740993e15", "1e-400", "-1e-400",
  "4.9406564584124654e-324", "1.7976931348623159e308", "-0", "-0.000e+20",
  "1e+999999999999999999999999999999", "1e-999999999999999999999999999999",
];

for (const token of riskyNumbers) {
  test(`A3.2 blocks ${token} before read/save/delete can lose numeric information`, () => {
    const raw = rawMetadata(`{"nested":[true,{"value":${token}},null]}`);
    for (const operation of ["read", "save", "delete"]) {
      const storage = memoryStorage(raw);
      let events = 0, ids = 0, confirmations = 0;
      const notify = () => { events += 1; };
      const result = operation === "read" ? readButtonPresets({ storage }) :
        operation === "delete" ? deleteButtonPreset({ storage, id: "legacy-1", notify }) :
        save(storage, { notify, createId: () => { ids += 1; return "new-id"; }, confirmReplace: () => { confirmations += 1; return true; } });
      assert.equal(result.ok, false);
      assert.equal(result.code, "numeric_precision_risk");
      assert.match(result.message, /número.*precisión.*conserva intacta/);
      assert.equal(result.persisted, false);
      assert.equal(result.raw, raw);
      assert.equal(storage.raw, raw);
      assert.equal(writes(storage), 0);
      assert.equal(events, 0);
      assert.equal(ids, 0);
      assert.equal(confirmations, 0);
    }
  });
}

const faithfulNumbers = [
  "0", "0.000e+99999999999999999999999", "1", "-1", "0.1", "-0.1", "1.25",
  "9007199254740991", "-9007199254740991", "9007199254740992", "9007199254740994",
  "-9007199254740992", "9007199254740992.000", "1.2300e+02", "1E+0003", "100e-2",
  "1e21", "1e-7", "5e-324", "1.7976931348623157e308",
];

for (const token of faithfulNumbers) {
  test(`A3.2 preserves decimal value ${token} without requiring binary exactness or identical spelling`, () => {
    const raw = rawMetadata(`{"value":${token},"origin":"legacy","array":[1,null,false]}`);
    const storage = memoryStorage(raw), original = JSON.parse(raw)[0];
    let events = 0;
    const notify = () => { events += 1; };
    assert.equal(readButtonPresets({ storage }).ok, true);
    assert.equal(storage.raw, raw);
    assert.equal(save(storage, { notify }).ok, true);
    assert.deepEqual(JSON.parse(storage.raw)[1], original);
    assert.equal(events, 1);
    assert.equal(deleteButtonPreset({ storage, id: "new-id", notify }).ok, true);
    assert.deepEqual(JSON.parse(storage.raw), [original]);
    assert.equal(events, 2);
    assert.equal(writes(storage), 2);
  });
}

test("A3.2 ignores numeric-looking text, numeric object keys, escaped quotes and Unicode escapes", () => {
  const metadata = String.raw`{"9007199254740993":"1e400 -0 1e-400","quotes":"\"9007199254740993\"","slash":"\\","odd":"a\\\"9007199254740993","unicode":"\u00229007199254740993\u0022","literal":"\\u0022","safe":0.1}`;
  const raw = rawMetadata(metadata), storage = memoryStorage(raw);
  const original = JSON.parse(raw)[0];
  assert.equal(save(storage).ok, true);
  assert.deepEqual(JSON.parse(storage.raw)[1], original);
  assert.equal(deleteButtonPreset({ storage, id: "new-id" }).ok, true);
  assert.deepEqual(JSON.parse(storage.raw), [original]);
});

test("A3.2 resumes numeric scanning after an escaped backslash and a closed string", () => {
  for (const metadata of [String.raw`{"s":"\\","n":9007199254740993}`, String.raw`{"s":"\\u0022","n":1e400}`]) {
    const raw = rawMetadata(metadata), storage = memoryStorage(raw);
    assert.equal(save(storage).code, "numeric_precision_risk");
    assert.equal(storage.raw, raw);
    assert.equal(writes(storage), 0);
  }
});

test("A3.2 fully nested arrays and objects retain valid metadata on unrelated deletion", () => {
  const old = JSON.parse(rawMetadata('{"nested":{"a":[0.1,{"n":1.25,"s":"1e400"}]},"label":"extensión"}'))[0];
  const raw = JSON.stringify([preset("remove"), old], null, 2), storage = memoryStorage(raw);
  assert.equal(deleteButtonPreset({ storage, id: "remove" }).ok, true);
  assert.deepEqual(JSON.parse(storage.raw), [old]);
});

test("A3.2 corrupt JSON is rejected without any write or success event", () => {
  for (const fragment of ['{"n":01}', '{"n":+1}', '{"n":1.}', '{"n":1e}', '{"n":--1}', '{"n":NaN}', '{"n":Infinity}', '{"s":"unterminated}', '{"s":"\\q"}']) {
    const raw = rawMetadata(fragment), storage = memoryStorage(raw);
    let events = 0;
    const result = save(storage, { notify: () => { events += 1; } });
    assert.equal(result.ok, false);
    assert.equal(result.code, "corrupt_library");
    assert.equal(storage.raw, raw);
    assert.equal(writes(storage), 0);
    assert.equal(events, 0);
  }
});

test("A3.2 cancellation does not touch a risky library or attempt a repair", () => {
  const raw = rawMetadata('{"value":1e400}'), storage = memoryStorage(raw);
  assert.equal(save(storage, { name: null }).cancelled, true);
  assert.deepEqual(storage.calls, []);
  assert.equal(storage.raw, raw);
});

test("A3.2 retains localStorage read/write failures and emits no false success", () => {
  const raw = rawMetadata('{"value":0.1}');
  for (const operation of ["save", "delete"]) {
    for (const mode of ["read", "write"]) {
      const storage = memoryStorage(raw);
      if (mode === "read") storage.getItem = () => { throw new Error("synthetic read failure"); };
      else storage.setItem = () => { throw new Error("synthetic quota failure"); };
      let events = 0;
      const notify = () => { events += 1; };
      const result = operation === "save" ? save(storage, { notify }) : deleteButtonPreset({ storage, id: "legacy-1", notify });
      assert.equal(result.code, mode === "read" ? "read_failed" : "write_failed");
      assert.equal(storage.raw, raw);
      assert.equal(events, 0);
    }
  }
});

test("A3.2 preserves limit-40 confirmation, cancellation and valid historical metadata", () => {
  const records = library(40).map(p => ({ ...p, metadata: { version: 1.25, external: "9007199254740993" } }));
  const raw = JSON.stringify(records, null, 2), storage = memoryStorage(raw);
  let events = 0, confirmations = 0;
  const notify = () => { events += 1; };
  const confirmReplace = old => { confirmations += 1; assert.deepEqual(old, records[39]); return false; };
  assert.equal(save(storage, { notify, confirmReplace }).cancelled, true);
  assert.equal(storage.raw, raw);
  assert.equal(writes(storage), 0);
  assert.equal(events, 0);
  assert.equal(confirmations, 1);
  assert.equal(save(storage, { notify, confirmReplace: old => { confirmations += 1; assert.deepEqual(old, records[39]); return true; } }).ok, true);
  assert.deepEqual(JSON.parse(storage.raw).slice(1), records.slice(0, 39));
  assert.equal(events, 1);
  assert.equal(confirmations, 2);
});

test("A3.2 blocks risky metadata before limit-40 confirmation even when it belongs to the discarded preset", () => {
  const raw = JSON.stringify(library(40)).replace('"legacy-39",', '"legacy-39","metadata":{"n":1e400},');
  const storage = memoryStorage(raw);
  let confirmations = 0, events = 0;
  const result = save(storage, { confirmReplace: () => { confirmations += 1; return true; }, notify: () => { events += 1; } });
  assert.equal(result.code, "numeric_precision_risk");
  assert.equal(storage.raw, raw);
  assert.equal(confirmations, 0);
  assert.equal(events, 0);
});

test("A3.2 handles exponent leading zeros and mantissa trailing zeros without rounding exponent arithmetic", () => {
  const token = '1.2300e+' + '0'.repeat(1000) + '2';
  const raw = rawMetadata(`{"n":${token}}`), storage = memoryStorage(raw);
  assert.equal(save(storage).ok, true);
  assert.equal(JSON.parse(storage.raw)[1].metadata.n, 123);
});
