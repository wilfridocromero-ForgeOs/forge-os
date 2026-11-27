// Pure conversation-view rules (scroll, composer, proposal lookup) kept
// outside React so they can be tested without a DOM.

export const NEAR_BOTTOM_PX = 120;
export const AT_BOTTOM_PX = 24;
export const ANCHOR_OFFSET_PX = 16;
export const USER_SCROLL_INTENT_MS = 400;
export const EMPTY_LIST = Object.freeze([]);

export const INITIAL_SCROLL_STATE = Object.freeze({
  following: true,
  anchored: false,
  showLatest: false,
  unread: false,
});

export function distanceFromBottom({ scrollTop, scrollHeight, clientHeight }) {
  return Math.max(0, scrollHeight - clientHeight - scrollTop);
}

function withVisibility(state, distance) {
  const atBottom = distance <= AT_BOTTOM_PX;
  return {
    ...state,
    showLatest: distance > NEAR_BOTTOM_PX,
    unread: atBottom ? false : state.unread,
  };
}

// A scroll event. Only user-initiated scrolls change follow mode: scrolling up
// releases it, and reaching the bottom by hand turns it back on.
export function reduceScroll(state, { metrics, previousTop, userInitiated }) {
  const distance = distanceFromBottom(metrics);
  let next = state;
  if (userInitiated && metrics.scrollTop < previousTop - 2) {
    next = { ...next, following: false, anchored: false };
  }
  if (userInitiated && distance <= AT_BOTTOM_PX) {
    next = { ...next, following: true, anchored: false };
  }
  return withVisibility(next, distance);
}

// New streamed content landed. If the latest content is out of view, the
// control appears with a quiet unread indicator.
export function reduceContentGrowth(state, metrics) {
  const distance = distanceFromBottom(metrics);
  const next = withVisibility(state, distance);
  return distance > NEAR_BOTTOM_PX ? { ...next, unread: true } : next;
}

export function reduceJumpToLatest(state) {
  return { ...state, following: true, anchored: false, showLatest: false, unread: false };
}

export function reduceNewTurn(state) {
  return { ...state, following: true, anchored: true, showLatest: false, unread: false };
}

export function scrollStatesEqual(left, right) {
  return left.following === right.following && left.anchored === right.anchored &&
    left.showLatest === right.showLatest && left.unread === right.unread;
}

// Where auto-follow may scroll to. While a new turn is anchored, following
// stops once the user's message reaches the top of the view, so long answers
// are read from their beginning instead of being chased to the bottom.
// Never returns a position above the current one.
export function followTarget({ metrics, anchorTop = null }) {
  const bottom = Math.max(0, metrics.scrollHeight - metrics.clientHeight);
  const capped = anchorTop === null
    ? bottom
    : Math.min(bottom, Math.max(0, anchorTop - ANCHOR_OFFSET_PX));
  return Math.max(metrics.scrollTop, capped);
}

// Enter sends; Shift+Enter is a newline; IME composition never sends.
export function shouldSubmitOnEnter(event) {
  if (event.key !== "Enter" || event.shiftKey) return false;
  const composing = event.isComposing || event.nativeEvent?.isComposing ||
    event.keyCode === 229;
  return !composing;
}

// Focus goes back to the composer only if nothing else claimed it: the user
// may have moved to another control on purpose. Touch devices are skipped so
// the keyboard does not pop open on its own.
export function shouldRestoreComposerFocus({ activeElement, body, composer, coarsePointer }) {
  if (coarsePointer || !composer) return false;
  if (!activeElement || activeElement === body) return true;
  return typeof composer.contains === "function" && composer.contains(activeElement) &&
    activeElement !== composer.querySelector?.("textarea");
}

// Groups proposals by the user message they answer. Messages without
// proposals share one frozen empty list so memoized rows keep equal props.
export function groupByUserMessage(rows) {
  const groups = new Map();
  for (const row of rows || []) {
    const list = groups.get(row.user_message_id);
    if (list) list.push(row);
    else groups.set(row.user_message_id, [row]);
  }
  return groups;
}

export function proposalsForMessage(groups, message) {
  if (message.role !== "assistant") return EMPTY_LIST;
  return groups.get(message.reply_to_message_id) || EMPTY_LIST;
}

export function prefersReducedMotion() {
  return typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

// Starter prompts map to read capabilities Orb really has today (tool names
// from orb-chat's registry). They fill the composer; the user decides to send.
export const ORB_STARTER_PROMPTS = Object.freeze([
  { text: "Analiza el estado general de mi negocio", capability: "get_organizational_intelligence" },
  { text: "Revisa mis proyectos y tareas pendientes", capability: "list_tasks" },
  { text: "Explícame mi Score y qué lo está afectando", capability: "get_score_breakdown" },
  { text: "Resume mi Discovery más reciente", capability: "get_discovery_summary" },
  { text: "Ayúdame a priorizar mis próximos pasos", capability: "get_organizational_intelligence" },
]);

const DAY_MS = 24 * 60 * 60 * 1000;

function conversationTime(conversation) {
  const time = new Date(conversation.last_message_at || conversation.updated_at || conversation.created_at || NaN).getTime();
  return Number.isNaN(time) ? null : time;
}

// Groups conversations (already sorted by recency) into Hoy / Ayer /
// Esta semana (the previous 7 days) / Anteriores, using local day boundaries.
export function groupConversationsByRecency(conversations, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const groups = [
    { key: "today", label: "Hoy", from: today, items: [] },
    { key: "yesterday", label: "Ayer", from: today - DAY_MS, items: [] },
    { key: "week", label: "Esta semana", from: today - 7 * DAY_MS, items: [] },
    { key: "older", label: "Anteriores", from: -Infinity, items: [] },
  ];
  for (const conversation of conversations || []) {
    const time = conversationTime(conversation);
    const group = time === null ? groups[3] : groups.find((candidate) => time >= candidate.from);
    group.items.push(conversation);
  }
  return groups.filter((group) => group.items.length).map(({ key, label, items }) => ({ key, label, items }));
}

// Only a finished answer can be copied: failed (interrupted), unfinished,
// retrying or streaming text is partial and must never leave the page looking
// complete.
export function canCopyAssistantMessage(message) {
  return message?.role === "assistant" && message.displayStatus === "completed" &&
    typeof message.content === "string" && message.content.trim() !== "";
}
