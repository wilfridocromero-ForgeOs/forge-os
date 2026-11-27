import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  conversationManagementError,
  emptyHistoryMessage,
  filterConversationsByTitle,
  historyResultsAnnouncement,
  insertConversation,
  mergeConfirmedChanges,
  normalizeSearchText,
  sortConversations,
} from "./orbConversationManagement.js";

const orb = readFileSync(new URL("../../app/Orb.jsx", import.meta.url), "utf8");
const service = readFileSync(new URL("../../services/OrbService.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../../app/Orb.css", import.meta.url), "utf8");
const fn = (name) => {
  const start = orb.indexOf(`function ${name}`);
  return orb.slice(start, orb.indexOf("\n  }\n", start));
};
const row = (id, title, extra = {}) => ({ id, title, status: "active", created_at: "2026-10-20T10:00:00Z", updated_at: "2026-10-20T10:00:00Z", last_message_at: null, ...extra });

// Search
test("title search ignores case, accents and word order; empty search shows all", () => {
  const list = [row("1", "Plán de VENTAS Q4"), row("2", "Revisión de clientes"), row("3", null), row("4", "Ventas internacionales")];
  assert.deepEqual(filterConversationsByTitle(list, "plan").map((c) => c.id), ["1"]);
  assert.deepEqual(filterConversationsByTitle(list, "  ventas   q4 ").map((c) => c.id), ["1"]);
  assert.deepEqual(filterConversationsByTitle(list, "q4 plan").map((c) => c.id), ["1"]);
  assert.deepEqual(filterConversationsByTitle(list, "REVISION").map((c) => c.id), ["2"]);
  assert.deepEqual(filterConversationsByTitle(list, "ventas").map((c) => c.id), ["1", "4"]);
  assert.deepEqual(filterConversationsByTitle(list, "nueva").map((c) => c.id), ["3"]);
  assert.deepEqual(filterConversationsByTitle(list, "xyz"), []);
  assert.equal(filterConversationsByTitle(list, "   "), list);
  assert.equal(normalizeSearchText("  Áéíóú  Ñ  "), "aeiou n");
});

test("empty states and result announcements are in Spanish", () => {
  assert.equal(emptyHistoryMessage({ filter: "active", query: "" }), "Tus conversaciones aparecerán aquí.");
  assert.equal(emptyHistoryMessage({ filter: "archived", query: "" }), "No tienes conversaciones archivadas.");
  assert.equal(emptyHistoryMessage({ filter: "active", query: " plan " }), "Ninguna conversación coincide con «plan».");
  assert.equal(emptyHistoryMessage({ filter: "archived", query: "plan" }), "Ninguna conversación archivada coincide con «plan».");
  assert.equal(historyResultsAnnouncement({ filter: "active", query: "", count: 3 }), "");
  assert.equal(historyResultsAnnouncement({ filter: "active", query: "p", count: 1 }), "1 conversación.");
  assert.equal(historyResultsAnnouncement({ filter: "archived", query: "p", count: 2 }), "2 conversaciones archivadas.");
});

// Order
test("lists keep the server order: active by last activity (never used last), archived by most recent", () => {
  const active = [row("old", "a", { last_message_at: "2026-10-21T10:00:00Z" }), row("none", "b"), row("new", "c", { last_message_at: "2026-10-23T10:00:00Z" })];
  assert.deepEqual(sortConversations(active).map((c) => c.id), ["new", "old", "none"]);
  const archived = [row("x", "x", { updated_at: "2026-10-21T10:00:00Z" }), row("y", "y", { updated_at: "2026-10-23T10:00:00Z" })];
  assert.deepEqual(sortConversations(archived, "archived").map((c) => c.id), ["y", "x"]);
  const restored = row("mid", "restored", { last_message_at: "2026-10-22T10:00:00Z" });
  assert.deepEqual(insertConversation(active, restored).map((c) => c.id), ["new", "mid", "old", "none"]);
  assert.deepEqual(insertConversation([...active, restored], { ...restored, title: "renamed" }).filter((c) => c.id === "mid").length, 1);
});

// Confirmed changes vs late responses (both lists)
test("late list responses cannot undo a confirmed restore or archive", () => {
  const confirmedAt = 2000;
  const restoredRow = row("r", "Restaurada", { updated_at: "2026-10-23T12:00:00Z", last_message_at: "2026-10-22T09:00:00Z" });
  const confirmed = new Map([["r", { title: "Restaurada", status: "active", updated_at: restoredRow.updated_at, row: restoredRow, confirmedAt }]]);
  // Active list requested before the restore was confirmed: the row is added back.
  const active = mergeConfirmedChanges([row("a", "A", { last_message_at: "2026-10-23T09:00:00Z" })], confirmed, { requestedAt: 1000 });
  assert.deepEqual(active.map((c) => c.id), ["a", "r"]);
  assert.equal("row" in active[1] || "confirmedAt" in active[1], false);
  // Requested after it: the server answer is trusted as is.
  assert.deepEqual(mergeConfirmedChanges([row("a", "A")], confirmed, { requestedAt: 3000 }).map((c) => c.id), ["a"]);
  // Archived list returned before the restore committed: the stale archived row is dropped.
  const staleArchived = [row("r", "Restaurada", { status: "archived", updated_at: "2026-10-23T11:00:00Z" })];
  assert.deepEqual(mergeConfirmedChanges(staleArchived, confirmed, { status: "archived", requestedAt: 1000 }), []);
  // M5.1 call shape still works.
  assert.deepEqual(mergeConfirmedChanges([row("a", "A")], new Map()).map((c) => c.id), ["a"]);
});

// Service
test("archived conversations are read with the existing select, never written or deleted", () => {
  const list = service.slice(service.indexOf("export async function listOrbArchivedConversations"), service.indexOf("// Users may only update"));
  assert.match(list, /\.select\("id, title, status, created_at, updated_at, last_message_at"\)\s*\.eq\("status", "archived"\)\s*\.order\("updated_at", \{ ascending: false \}\)/);
  assert.doesNotMatch(list, /\.update\(|\.insert\(|\.upsert\(|\.delete\(|\.rpc\(/);
  assert.doesNotMatch(service, /\.delete\(/);
  assert.match(fn("restoreArchivedConversation"), /await setOrbConversationStatus\(id, "active"\)/);
});

// Restore
test("restore is confirmed by the server first; a failure changes nothing", () => {
  const restore = fn("restoreArchivedConversation");
  const confirm = restore.indexOf('await setOrbConversationStatus(id, "active")');
  assert.ok(confirm > 0);
  assert.ok(restore.indexOf("setArchivedView(") > confirm);
  assert.ok(restore.indexOf("setConversations((current) => insertConversation(current, row))") > confirm);
  const failure = restore.slice(restore.indexOf("} catch (requestError) {"));
  assert.doesNotMatch(failure, /setArchivedView|setConversations|insertConversation/);
  assert.match(failure, /conversationManagementError\(requestError, "No se pudo restaurar la conversación\."\)/);
  assert.match(conversationManagementError({ code: "42501", message: "new row violates row-level security" }, "x"), /No puedes modificar esta conversación/);
});

test("restore is blocked while streaming and runs once per conversation", () => {
  const restore = fn("restoreArchivedConversation");
  assert.match(restore, /if \(sendingRef\.current\) \{[\s\S]*?Espera a que Orb termine de responder para restaurar[\s\S]*?return;/);
  assert.match(restore, /if \(!beginConversationOp\(id, "restore"\)\) return;/);
  assert.match(restore, /finally \{ endConversationOp\(id\); \}/);
  const button = orb.slice(orb.indexOf('className="orb-archived-restore"'), orb.indexOf("</button>", orb.indexOf('className="orb-archived-restore"')));
  assert.match(button, /disabled=\{sending \|\| Boolean\(op\)\}/);
  assert.match(button, /aria-label=\{`Restaurar «\$\{title\}»`\}/);
});

// Isolation by user and organization
test("archived results apply and show only for the user and organization that loaded them", () => {
  const load = fn("loadArchivedConversations");
  assert.match(load, /const scope = scopeRef\.current;\n\s+if \(!scope\) return;/);
  assert.match(load, /const seq = \+\+archivedRequestSeq\.current;/);
  assert.equal((load.match(/if \(seq !== archivedRequestSeq\.current \|\| scopeRef\.current !== scope\) return;/g) || []).length, 2);
  assert.match(orb, /const archived = archivedView\.scope === managementScope \? archivedView : \{ status: "idle", rows: \[\] \};/);
  assert.match(fn("restoreArchivedConversation"), /if \(scopeRef\.current !== scope\) return;/);
});

// Filters, view and navigation
test("Activas/Archivadas is a toggle group; Archivadas reloads on open and its rows only restore", () => {
  assert.match(orb, /role="group" aria-label="Mostrar conversaciones"/);
  assert.match(orb, /aria-pressed=\{historyFilter === "active"\}/);
  assert.match(orb, /aria-pressed=\{historyFilter === "archived"\}/);
  assert.match(fn("selectHistoryFilter"), /if \(filter === "archived"\) void loadArchivedConversations\(\);/);
  const archivedBlock = orb.slice(orb.indexOf('className="orb-archived-list"'), orb.indexOf("</aside>"));
  assert.doesNotMatch(archivedBlock, /selectConversation|renameOrbConversation|startRename|archiveConversation/);
  assert.match(archivedBlock, /Reintentar/);
  assert.match(archivedBlock, /emptyHistoryMessage\(\{ filter: "archived", query: historySearch \}\)/);
});

test("search: Escape clears first, the field lives in the drawer focus trap, results are announced", () => {
  assert.match(fn("handleHistorySearchKeyDown"), /if \(event\.key !== "Escape" \|\| !historySearch\) return;\n\s+event\.preventDefault\(\); event\.stopPropagation\(\);/);
  assert.match(orb, /querySelectorAll\("button:not\(\[disabled\]\), input:not\(\[disabled\]\)"\)/);
  assert.match(orb, /<input ref=\{historySearchRef\} type="search"/);
  assert.match(orb, /<p className="orb-sr-only" role="status">\{historyResults\}<\/p>/);
  assert.match(orb, /const visibleActive = useMemo\(\(\) => filterConversationsByTitle\(conversations, historySearch\)/);
  assert.match(orb, /groupConversationsByRecency\(visibleActive\)/);
});

test("touch targets reach 44px and the search field does not trigger zoom", () => {
  const m52 = css.slice(css.indexOf("/* M5.2 history search"));
  assert.match(m52, /\.orb-history-search input\{[^}]*font-size:16px/);
  assert.match(m52, /@media\(max-width:1023px\)\{\n\s+\.orb-history-filters button\{min-height:2\.75rem\}/);
  assert.match(m52, /\.orb-archived-restore,\.orb-history-error button\{min-height:2\.75rem/);
});
