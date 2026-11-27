import { isNetworkFailure } from "./orbRequest.js";

// Mirrors the orb_conversations check: char_length(btrim(title)) between 1 and 120.
// Postgres counts characters, not UTF-16 units, so emoji count once.
export const CONVERSATION_TITLE_MAX = 120;
export const ARCHIVE_UNDO_MS = 6000;

export function normalizeConversationTitle(raw) {
  const title = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!title) return { ok: false, reason: "empty", title };
  if ([...title].length > CONVERSATION_TITLE_MAX) return { ok: false, reason: "too_long", title };
  return { ok: true, title };
}

export function titleValidationMessage(reason) {
  return reason === "too_long"
    ? `El título puede tener hasta ${CONVERSATION_TITLE_MAX} caracteres.`
    : "Escribe un título para la conversación.";
}

// Identifies who may act on an undo offer; an offer made under another user or
// organization is never applied.
export function conversationScope({ userId, organizationId }) {
  return userId && organizationId ? `${userId}:${organizationId}` : null;
}

export function replaceConversation(conversations, row) {
  return conversations.map((item) => item.id === row.id ? { ...item, ...row } : item);
}

export function removeConversation(conversations, id) {
  const index = conversations.findIndex((item) => item.id === id);
  if (index === -1) return { conversations, removed: null };
  return {
    conversations: conversations.filter((item) => item.id !== id),
    removed: { conversation: conversations[index], index },
  };
}

// Undo puts the conversation back where it was, never twice.
export function restoreConversation(conversations, removed, row = null) {
  if (!removed || conversations.some((item) => item.id === removed.conversation.id)) return conversations;
  const next = [...conversations];
  next.splice(Math.min(removed.index, next.length), 0, { ...removed.conversation, ...(row || {}) });
  return next;
}

// A conversation-list response requested before a confirmed rename, archive or
// restore can arrive after it. Confirmed changes win over older rows (by
// updated_at) and only rows of the listed status are kept. A row confirmed
// into this status after the request started (a restore while the active list
// was loading) is added back from the confirmed server row.
export function mergeConfirmedChanges(rows, confirmed, { status = "active", requestedAt = null } = {}) {
  const merged = rows
    .map((row) => {
      const change = confirmed.get(row.id);
      if (!change) return row;
      const rowTime = Date.parse(row.updated_at || "") || 0;
      const changeTime = Date.parse(change.updated_at || "") || 0;
      return rowTime < changeTime ? { ...row, title: change.title, status: change.status, updated_at: change.updated_at } : row;
    })
    .filter((row) => (row.status || "active") === status);
  if (requestedAt === null) return merged;
  const missing = [...confirmed.values()].filter((change) =>
    change.row && change.status === status && change.confirmedAt > requestedAt &&
    !merged.some((row) => row.id === change.row.id));
  return missing.length ? sortConversations([...merged, ...missing.map((change) => change.row)], status) : merged;
}

const time = (value) => Date.parse(value || "") || null;

// Same order as the server queries: active by last activity (never-used last),
// archived by most recently archived.
export function sortConversations(conversations, status = "active") {
  const key = status === "archived"
    ? (row) => [time(row.updated_at), time(row.created_at)]
    : (row) => [time(row.last_message_at), time(row.created_at)];
  return [...conversations].sort((left, right) => {
    const [a1, a2] = key(left);
    const [b1, b2] = key(right);
    if (a1 !== b1) return a1 === null ? 1 : b1 === null ? -1 : b1 - a1;
    return (b2 || 0) - (a2 || 0);
  });
}

export function insertConversation(conversations, row, status = "active") {
  return sortConversations([...conversations.filter((item) => item.id !== row.id), row], status);
}

// Case- and accent-insensitive title search; every word must match.
export function normalizeSearchText(value) {
  return String(value ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es").replace(/\s+/g, " ").trim();
}

export function filterConversationsByTitle(conversations, query) {
  const terms = normalizeSearchText(query).split(" ").filter(Boolean);
  if (!terms.length) return conversations;
  return conversations.filter((conversation) => {
    const title = normalizeSearchText(conversation.title || "Nueva conversación");
    return terms.every((term) => title.includes(term));
  });
}

export function emptyHistoryMessage({ filter, query }) {
  const trimmed = String(query ?? "").trim();
  if (trimmed) return `Ninguna conversación ${filter === "archived" ? "archivada " : ""}coincide con «${trimmed}».`;
  return filter === "archived" ? "No tienes conversaciones archivadas." : "Tus conversaciones aparecerán aquí.";
}

export function historyResultsAnnouncement({ filter, query, count }) {
  if (!String(query ?? "").trim()) return "";
  const noun = count === 1 ? "conversación" : "conversaciones";
  return `${count} ${noun}${filter === "archived" ? (count === 1 ? " archivada" : " archivadas") : ""}.`;
}

// Reviewed copy only: Supabase/PostgREST text never reaches the UI.
export function conversationManagementError(error, fallback) {
  if (isNetworkFailure(error)) return "No se pudo conectar con Orb. Revisa tu conexión e inténtalo de nuevo.";
  if (error?.code === "42501" || error?.code === "PGRST116") {
    return "No puedes modificar esta conversación. Puede que ya no esté disponible en tu organización.";
  }
  if (error?.code === "23514" || error?.code === "22001") return titleValidationMessage("too_long");
  return fallback;
}
