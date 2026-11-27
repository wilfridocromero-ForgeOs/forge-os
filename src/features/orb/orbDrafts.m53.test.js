import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  DRAFT_POLICY,
  NEW_CONVERSATION_DRAFT,
  ORB_DRAFT_PERSISTENCE,
  containsSecretLikeText,
  createDraftStore,
  createLocalStorageDraftAdapter,
  draftConversationKey,
  orbDraftStore,
} from "./orbDrafts.js";

const orb = readFileSync(new URL("../../app/Orb.jsx", import.meta.url), "utf8");
const auth = readFileSync(new URL("../../Context/AuthContext.jsx", import.meta.url), "utf8");
const drafts = readFileSync(new URL("./orbDrafts.js", import.meta.url), "utf8");
const fn = (name) => { const start = orb.indexOf(`function ${name}(`); return orb.slice(start, orb.indexOf("\n  }\n", start)); };

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get length() { return data.size; },
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
  };
}
function fakeTimers() {
  const pending = new Map(); let id = 0;
  return {
    setTimeout: (callback) => { id += 1; pending.set(id, callback); return id; },
    clearTimeout: (handle) => pending.delete(handle),
    runAll: () => { for (const [handle, callback] of [...pending]) { pending.delete(handle); callback(); } },
    get size() { return pending.size; },
  };
}
const A = "user-a:org-1";
const A2 = "user-a:org-2";
const B = "user-b:org-1";

// Isolation
test("drafts are isolated by user, organization and conversation", () => {
  const store = createDraftStore();
  store.write(A, "c1", "Plan de ventas");
  assert.equal(store.read(A, "c1"), "Plan de ventas");
  assert.equal(store.read(A2, "c1"), "");
  assert.equal(store.read(B, "c1"), "");
  assert.equal(store.read(A, "c2"), "");
  assert.equal(store.read(null, "c1"), "");
  store.write(null, "c1", "sin alcance");
  assert.deepEqual([...store.keys(null)], []);
  assert.equal(draftConversationKey(null), NEW_CONVERSATION_DRAFT);
  assert.equal(draftConversationKey("c9"), "c9");
});

test("blank drafts are removed, long drafts are capped, the oldest beyond the limit are dropped", () => {
  let now = 1000;
  const store = createDraftStore({ now: () => now });
  store.write(A, "c1", "   \n ");
  assert.deepEqual([...store.keys(A)], []);
  store.write(A, "c1", "x".repeat(DRAFT_POLICY.maxLength + 50));
  assert.equal(store.read(A, "c1").length, DRAFT_POLICY.maxLength);
  for (let index = 0; index < DRAFT_POLICY.maxDraftsPerScope + 3; index += 1) { now += 1; store.write(A, `k${index}`, `t${index}`); }
  const keys = [...store.keys(A)];
  assert.equal(keys.length, DRAFT_POLICY.maxDraftsPerScope);
  assert.ok(!keys.includes("c1") && !keys.includes("k0") && keys.includes(`k${DRAFT_POLICY.maxDraftsPerScope + 2}`));
});

test("drafts expire after the retention period", () => {
  let now = 0;
  const store = createDraftStore({ now: () => now });
  store.write(A, "c1", "temporal");
  now = DRAFT_POLICY.ttlMs - 1;
  assert.equal(store.read(A, "c1"), "temporal");
  now = DRAFT_POLICY.ttlMs + 2;
  assert.equal(store.read(A, "c1"), "");
});

// Late changes never replace a newer draft
test("retarget moves composer text without replacing a newer draft", () => {
  let now = 100;
  const store = createDraftStore({ now: () => now });
  store.write(A, "old", "escrito antes");
  now = 200; store.write(A, "new", "más reciente");
  // Older composer text arriving at a slot with a newer draft: the newer one wins.
  assert.equal(store.retarget(A, "old", "new", "escrito antes"), "más reciente");
  assert.equal(store.read(A, "old"), "escrito antes");
  // Newer composer text moves and leaves the source empty.
  now = 300; store.write(A, "c1", "lo último");
  assert.equal(store.retarget(A, "c1", "c2", "lo último"), "lo último");
  assert.equal(store.read(A, "c1"), "");
  assert.equal(store.read(A, "c2"), "lo último");
  // Empty composer shows whatever the target already had.
  assert.equal(store.retarget(A, "c2", "new", ""), "más reciente");
  assert.equal(store.retarget(A, "c2", "c2", "igual"), "igual");
});

// Device persistence (simulated storage only)
test("memory mode never writes to the device", () => {
  assert.equal(ORB_DRAFT_PERSISTENCE, "memory");
  assert.equal(orbDraftStore.persistent, false);
  const timers = fakeTimers();
  const store = createDraftStore({ timers });
  store.write(A, "c1", "solo memoria");
  store.flush();
  assert.equal(timers.size, 0);
  assert.match(drafts, /import\.meta\.env\?\.VITE_ORB_DRAFT_PERSISTENCE === "device" \? "device" : "memory"/);
});

test("device mode: debounced write, survives a reload, honours TTL and isolation", () => {
  const storage = fakeStorage();
  const timers = fakeTimers();
  let now = 5000;
  const first = createDraftStore({ durable: createLocalStorageDraftAdapter(storage), timers, now: () => now });
  first.write(A, "c1", "borrador persistente");
  assert.equal(storage.length, 0, "nothing written before the debounce");
  timers.runAll();
  const raw = JSON.parse(storage.getItem(`${DRAFT_POLICY.storagePrefix}${A}`));
  assert.deepEqual(Object.keys(raw), ["c1"]);
  assert.deepEqual(Object.keys(raw.c1).sort(), ["text", "updatedAt"]);
  // A reload is a new store reading the same storage.
  const reloaded = createDraftStore({ durable: createLocalStorageDraftAdapter(storage), timers, now: () => now });
  assert.equal(reloaded.read(A, "c1"), "borrador persistente");
  assert.equal(reloaded.read(B, "c1"), "");
  now += DRAFT_POLICY.ttlMs + 1;
  const late = createDraftStore({ durable: createLocalStorageDraftAdapter(storage), timers, now: () => now });
  assert.equal(late.read(A, "c1"), "");
});

test("credential-looking text stays in memory and is never written to the device", () => {
  const storage = fakeStorage();
  const timers = fakeTimers();
  const store = createDraftStore({ durable: createLocalStorageDraftAdapter(storage), timers });
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlLXRlc3Q";
  store.write(A, "c1", `mi token es ${jwt}`);
  store.write(A, "c2", "texto normal");
  store.flush();
  assert.equal(store.read(A, "c1").includes(jwt), true);
  const raw = storage.getItem(`${DRAFT_POLICY.storagePrefix}${A}`);
  assert.ok(!raw.includes("eyJ"));
  assert.deepEqual(Object.keys(JSON.parse(raw)), ["c2"]);
  for (const secret of [jwt, "sk-abcdefghijklmnopqrstuvwxyz123", "sb_secret_abcdefghijkl", "-----BEGIN PRIVATE KEY-----", "usa service_role"]) {
    assert.equal(containsSecretLikeText(secret), true, secret);
  }
  assert.equal(containsSecretLikeText("Revisemos el plan comercial del Q4"), false);
});

test("sign-out purge removes every draft of this app and nothing else", () => {
  const storage = fakeStorage({ "orvesen-theme": "dark", "sb-x-auth-token": "{}" });
  const timers = fakeTimers();
  const store = createDraftStore({ durable: createLocalStorageDraftAdapter(storage), timers });
  store.write(A, "c1", "uno"); store.write(B, "c1", "dos"); store.flush();
  assert.equal(storage.length, 4);
  store.purgeAll();
  assert.deepEqual([...storage.data.keys()].sort(), ["orvesen-theme", "sb-x-auth-token"]);
  assert.equal(store.read(A, "c1"), "");
  assert.equal(timers.size, 0);
});

test("corrupted or unavailable storage degrades to memory without errors", () => {
  const corrupted = fakeStorage({ [`${DRAFT_POLICY.storagePrefix}${A}`]: "{not json" });
  assert.equal(createDraftStore({ durable: createLocalStorageDraftAdapter(corrupted), timers: fakeTimers() }).read(A, "c1"), "");
  const hostile = fakeStorage({ [`${DRAFT_POLICY.storagePrefix}${A}`]: JSON.stringify({ c1: { text: 42 }, c2: "x", c3: { text: "ok", updatedAt: Date.now() } }) });
  const store = createDraftStore({ durable: createLocalStorageDraftAdapter(hostile), timers: fakeTimers() });
  assert.deepEqual([...store.keys(A)], ["c3"]);
  const broken = { get length() { throw new Error("denied"); }, getItem() { throw new Error("denied"); }, setItem() { throw new Error("quota"); }, removeItem() { throw new Error("denied"); }, key() { return null; } };
  const resilient = createDraftStore({ durable: createLocalStorageDraftAdapter(broken), timers: fakeTimers() });
  resilient.write(A, "c1", "sigue en memoria");
  assert.doesNotThrow(() => resilient.flush());
  assert.doesNotThrow(() => resilient.purgeAll());
});

// Integration in Orb.jsx and AuthContext
test("drafts only ever fill the composer; nothing is sent automatically", () => {
  for (const name of ["updateDraft", "rememberDraft", "showDraftFor", "carryDraftTo", "clearCurrentDraft"]) {
    assert.ok(fn(name).length > 20, name);
    assert.doesNotMatch(fn(name), /sendMessage|streamOrbMessage|createOrbConversation/, name);
  }
  assert.doesNotMatch(drafts, /sendMessage|streamOrbMessage|fetch\(|supabase/);
  assert.match(orb, /onChange=\{\(event\) => updateDraft\(event\.target\.value\)\}/);
});

test("user switches restore the target draft; other switches carry text without overwriting newer drafts", () => {
  assert.ok(fn("selectConversation").indexOf("showDraftFor(id);") < fn("selectConversation").indexOf("setActiveConversationId(id)"));
  assert.ok(fn("startNewConversation").indexOf("showDraftFor(null);") < fn("startNewConversation").indexOf("setActiveConversationId(null)"));
  assert.doesNotMatch(fn("startNewConversation"), /setDraft\(""\)/);
  assert.match(orb, /if \(draftKeyRef\.current\.key === draftConversationKey\(activeConversationId\)\) return;\n\s+carryDraftTo\(activeConversationId\);/);
  assert.match(fn("carryDraftTo"), /orbDraftStore\.retarget\(scope, fromKey, toKey, draftRef\.current\)/);
});

test("send clears only that conversation's draft; retry keeps the composer and its draft", () => {
  const send = orb.slice(orb.indexOf("async function sendMessage"), orb.indexOf("const clientMessageId"));
  assert.match(send, /if \(!retry\) setDraft\(""\);\n(?:.*\n)?\s+if \(!retry\) clearCurrentDraft\(\);/);
  const offline = send.slice(0, send.indexOf("setSending(true)"));
  assert.doesNotMatch(offline, /clearCurrentDraft|setDraft/);
});

test("a different user or organization shows only its own drafts; sign-out purges the device", () => {
  assert.match(orb, /if \(draftKeyRef\.current\.scope === managementScope\) return;/);
  assert.match(orb, /setDraft\(orbDraftStore\.read\(managementScope, key\)\);/);
  assert.match(orb, /setDraftKeys\(orbDraftStore\.keys\(managementScope\)\);/);
  assert.match(auth, /if \(!nextSession\) orbDraftStore\.purgeAll\(\);/);
  assert.match(orb, /window\.addEventListener\("pagehide", orbDraftStore\.flush\);/);
});

test("saved drafts are signalled in the history without leaking text", () => {
  assert.match(orb, /\{draftKeys\.has\(conversation\.id\) && conversation\.id !== activeConversationId \? <em className="orb-draft-badge">Borrador<\/em> : null\}/);
  assert.match(orb, /draftKeys\.has\(NEW_CONVERSATION_DRAFT\) && activeConversationId \? <em className="orb-draft-badge">Borrador<\/em>/);
});
