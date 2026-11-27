import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  ARCHIVE_UNDO_MS,
  CONVERSATION_TITLE_MAX,
  conversationManagementError,
  conversationScope,
  mergeConfirmedChanges,
  normalizeConversationTitle,
  removeConversation,
  replaceConversation,
  restoreConversation,
  titleValidationMessage,
} from "./orbConversationManagement.js";

const orb = readFileSync(new URL("../../app/Orb.jsx", import.meta.url), "utf8");
const service = readFileSync(new URL("../../services/OrbService.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../../app/Orb.css", import.meta.url), "utf8");
const fn = (name, end) => orb.slice(orb.indexOf(`async function ${name}`), orb.indexOf(end, orb.indexOf(`async function ${name}`)));
const list = [
  { id: "a", title: "Uno", status: "active", updated_at: "2026-10-23T10:00:00Z" },
  { id: "b", title: "Dos", status: "active", updated_at: "2026-10-23T10:00:00Z" },
  { id: "c", title: "Tres", status: "active", updated_at: "2026-10-23T10:00:00Z" },
];

// Title contract (mirrors char_length(btrim(title)) between 1 and 120)
test("titles are trimmed, single-line and limited to 120 characters", () => {
  assert.deepEqual(normalizeConversationTitle("  Plan  de\n ventas\t"), { ok: true, title: "Plan de ventas" });
  assert.equal(normalizeConversationTitle("").reason, "empty");
  assert.equal(normalizeConversationTitle("   \n ").reason, "empty");
  assert.equal(normalizeConversationTitle(null).reason, "empty");
  assert.equal(normalizeConversationTitle("x".repeat(CONVERSATION_TITLE_MAX)).ok, true);
  assert.equal(normalizeConversationTitle("x".repeat(CONVERSATION_TITLE_MAX + 1)).reason, "too_long");
  // Postgres counts characters: 120 emoji are valid although .length is 240.
  assert.equal(normalizeConversationTitle("🚀".repeat(120)).ok, true);
  assert.equal(normalizeConversationTitle("🚀".repeat(121)).reason, "too_long");
  assert.match(titleValidationMessage("too_long"), /120 caracteres/);
  assert.match(titleValidationMessage("empty"), /Escribe un título/);
});

// List helpers: order is preserved and undo restores the position
test("rename replaces in place; archive removes; undo restores the original position once", () => {
  assert.deepEqual(replaceConversation(list, { id: "b", title: "Nuevo" }).map((c) => c.title), ["Uno", "Nuevo", "Tres"]);
  const { conversations, removed } = removeConversation(list, "b");
  assert.deepEqual(conversations.map((c) => c.id), ["a", "c"]);
  assert.deepEqual(removed, { conversation: list[1], index: 1 });
  const restored = restoreConversation(conversations, removed, { status: "active", updated_at: "2026-10-23T11:00:00Z" });
  assert.deepEqual(restored.map((c) => c.id), ["a", "b", "c"]);
  assert.equal(restored[1].updated_at, "2026-10-23T11:00:00Z");
  assert.equal(restoreConversation(restored, removed), restored);
  assert.deepEqual(restoreConversation([], removed).map((c) => c.id), ["b"]);
  assert.deepEqual(removeConversation(list, "zzz"), { conversations: list, removed: null });
});

test("confirmed changes win over older list rows and archived rows are not listed", () => {
  const confirmed = new Map([
    ["a", { title: "Renombrada", status: "active", updated_at: "2026-10-23T12:00:00Z" }],
    ["b", { title: "Dos", status: "archived", updated_at: "2026-10-23T12:00:00Z" }],
    ["c", { title: "Vieja", status: "active", updated_at: "2026-10-23T09:00:00Z" }],
  ]);
  const merged = mergeConfirmedChanges(list, confirmed);
  assert.deepEqual(merged.map((c) => [c.id, c.title]), [["a", "Renombrada"], ["c", "Tres"]]);
  assert.deepEqual(mergeConfirmedChanges(list, new Map()).map((c) => c.id), ["a", "b", "c"]);
});

test("undo offers are scoped to one user and one organization", () => {
  assert.equal(conversationScope({ userId: "u1", organizationId: "o1" }), "u1:o1");
  assert.equal(conversationScope({ userId: "u1", organizationId: null }), null);
  assert.equal(conversationScope({ userId: null, organizationId: "o1" }), null);
  assert.equal(ARCHIVE_UNDO_MS, 6000);
});

// Errors never expose Supabase text
test("permission, network and validation errors use reviewed Spanish copy only", () => {
  const raw = (code, message) => ({ code, message, details: "row-level security", hint: null });
  assert.match(conversationManagementError(new TypeError("Failed to fetch"), "x"), /Revisa tu conexión/);
  assert.match(conversationManagementError(raw("", "TypeError: Failed to fetch"), "x"), /Revisa tu conexión/);
  assert.match(conversationManagementError(raw("42501", "new row violates row-level security policy"), "x"), /No puedes modificar esta conversación/);
  assert.match(conversationManagementError(raw("PGRST116", "JSON object requested, multiple (or no) rows returned"), "x"), /No puedes modificar esta conversación/);
  assert.match(conversationManagementError(raw("23514", 'violates check constraint "orb_conversations_title_check"'), "x"), /120 caracteres/);
  assert.equal(conversationManagementError(raw("XX000", "internal error relation orb_conversations"), "No se pudo archivar la conversación."), "No se pudo archivar la conversación.");
  for (const text of [conversationManagementError(raw("42501", "policy orb"), "f"), conversationManagementError(raw("23514", "check"), "f")]) {
    assert.doesNotMatch(text, /row-level|policy|constraint|orb_conversations|JSON/);
  }
});

// Service contract: existing column grant only
test("the service writes only title or status, by id, and never deletes", () => {
  const update = service.slice(service.indexOf("async function updateOrbConversation"), service.indexOf("export async function createOrbConversation"));
  assert.match(update, /\.from\("orb_conversations"\)\s*\.update\(patch\)\s*\.eq\("id", conversationId\)/);
  assert.match(update, /\.single\(\)/);
  assert.match(update, /renameOrbConversation\(conversationId, title\) \{\n\s+return updateOrbConversation\(conversationId, \{ title \}\);/);
  assert.match(update, /setOrbConversationStatus\(conversationId, status\) \{\n\s+if \(status !== "active" && status !== "archived"\) throw/);
  assert.match(update, /return updateOrbConversation\(conversationId, \{ status \}\);/);
  assert.doesNotMatch(service, /\.delete\(|organization_id:|created_by:|\.rpc\("(archive|rename|delete)/);
});

// UI behaviour required by the M5.1 authorization
test("archive is confirmed by the server before the view changes; failure changes nothing", () => {
  const archive = fn("archiveConversation", "async function undoArchive");
  const confirm = archive.indexOf('await setOrbConversationStatus(id, "archived")');
  assert.ok(confirm > 0);
  assert.ok(archive.indexOf("removeConversation(conversationsRef.current, id)") > confirm);
  assert.ok(archive.indexOf("leaveArchivedConversation()") > confirm);
  const failure = archive.slice(archive.indexOf("} catch (requestError) {"));
  assert.doesNotMatch(failure, /leaveArchivedConversation|setConversations|setActiveConversationId|removeConversation/);
});

test("the open conversation cannot be archived or sent to while streaming or archiving", () => {
  const archive = fn("archiveConversation", "async function undoArchive");
  assert.match(archive, /if \(sendingRef\.current\) \{[\s\S]*?Espera a que Orb termine de responder para archivar[\s\S]*?return;/);
  const options = orb.slice(orb.indexOf('className="orb-conversation-more"'), orb.indexOf("</button>", orb.indexOf('className="orb-conversation-more"')));
  assert.match(options, /disabled=\{sending \|\| Boolean\(op\)\}/);
  const send = orb.slice(orb.indexOf("async function sendMessage"), orb.indexOf("setSending(true)"));
  assert.match(send, /\["archive", "restore"\]\.includes\(conversationOpsRef\.current\.get\(activeConversationId\)\)/);
});

test("one operation per conversation: duplicate taps are ignored", () => {
  const begin = orb.slice(orb.indexOf("function beginConversationOp"), orb.indexOf("function endConversationOp"));
  assert.match(begin, /if \(conversationOpsRef\.current\.has\(id\)\) return false;/);
  for (const name of ["submitRename", "archiveConversation", "undoArchive"]) {
    assert.match(fn(name, "\n  }\n"), /if \(!beginConversationOp\(/, name);
  }
  assert.match(orb, /finally \{ endConversationOp\(id\); \}/);
  assert.match(orb, /finally \{ endConversationOp\(offer\.id\); \}/);
});

test("undo is scoped: the timer only expires the offer and a foreign offer is refused", () => {
  const archive = fn("archiveConversation", "async function undoArchive");
  const timer = archive.slice(archive.indexOf("window.setTimeout("), archive.indexOf("ARCHIVE_UNDO_MS);"));
  assert.match(timer, /setArchiveUndo\(\(current\) => current === offer \? null : current\)/);
  assert.doesNotMatch(timer, /setOrbConversationStatus|restoreConversation|setConversations/);
  const undo = fn("undoArchive", "\n  }\n");
  assert.match(undo, /if \(offer\.scope !== scopeRef\.current\) \{ setArchiveUndo\(null\); return; \}/);
  assert.match(orb, /const visibleArchiveUndo = archiveUndo && archiveUndo\.scope === managementScope \? archiveUndo : null;/);
  assert.match(orb, /useEffect\(\(\) => \(\) => \{ if \(archiveUndoTimer\.current\) window\.clearTimeout\(archiveUndoTimer\.current\); \}, \[\]\);/);
});

test("late conversation-list responses cannot resurrect or rename back confirmed changes", () => {
  // M5.2: both active-list loads pass the request start, so a restore confirmed
  // while a load is in flight is added back.
  assert.equal((orb.match(/mergeConfirmedChanges\(.*?, confirmedConversationChanges\.current, \{ requestedAt \}\)/g) || []).length, 2);
  assert.match(orb, /confirmedConversationChanges\.current\.clear\(\);/);
});

test("keyboard and touch: Escape cancels locally, inputs stay in the drawer focus trap, 44px targets", () => {
  assert.match(orb, /querySelectorAll\("button:not\(\[disabled\]\), input:not\(\[disabled\]\)"\)/);
  assert.match(orb, /onKeyDown=\{\(event\) => \{ if \(event\.key === "Escape"\) \{ event\.preventDefault\(\); event\.stopPropagation\(\); cancelRename\(conversation\.id\); \} \}\}/);
  assert.match(orb, /event\.preventDefault\(\); event\.stopPropagation\(\);\n\s+setConversationMenuId\(null\);/);
  assert.match(orb, /aria-expanded=\{menuOpen\} aria-controls=\{menuOpen \? menuId : undefined\}/);
  assert.match(orb, /aria-label="Nuevo título de la conversación"/);
  const m51 = css.slice(css.indexOf("/* M5.1 conversation management"));
  assert.match(m51, /@media\(max-width:1023px\)\{\n\s+\.orb-conversation-more\{width:2\.75rem;height:2\.75rem\}/);
  assert.match(m51, /\.orb-conversation-rename input\{[^}]*font-size:16px/);
});
