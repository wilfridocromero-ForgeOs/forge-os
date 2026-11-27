import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  ANCHOR_OFFSET_PX,
  EMPTY_LIST,
  INITIAL_SCROLL_STATE,
  NEAR_BOTTOM_PX,
  distanceFromBottom,
  followTarget,
  groupByUserMessage,
  proposalsForMessage,
  reduceContentGrowth,
  reduceJumpToLatest,
  reduceNewTurn,
  reduceScroll,
  shouldRestoreComposerFocus,
  shouldSubmitOnEnter,
} from "./orbConversationView.js";
import { appendAssistantDelta } from "./orbStream.js";

const orbSource = readFileSync(new URL("../../app/Orb.jsx", import.meta.url), "utf8");
const markdownSource = readFileSync(new URL("./OrbMarkdown.jsx", import.meta.url), "utf8");
const cssSource = readFileSync(new URL("../../app/Orb.css", import.meta.url), "utf8");

// Viewport 600px tall over 3000px of content.
const at = (scrollTop, scrollHeight = 3000, clientHeight = 600) => ({ scrollTop, scrollHeight, clientHeight });
const BOTTOM = 2400;

test("1. follow turns off when the user scrolls up", () => {
  const next = reduceScroll(INITIAL_SCROLL_STATE, { metrics: at(2000), previousTop: BOTTOM, userInitiated: true });
  assert.equal(next.following, false);
  assert.equal(next.anchored, false);
});

test("2. follow turns back on when the user returns to the bottom by hand (old bug)", () => {
  const away = { ...INITIAL_SCROLL_STATE, following: false, showLatest: true, unread: true };
  const back = reduceScroll(away, { metrics: at(BOTTOM - 10), previousTop: 1800, userInitiated: true });
  assert.equal(back.following, true);
  assert.equal(back.showLatest, false);
  assert.equal(back.unread, false);
});

test("auto-follow scrolls never change follow mode", () => {
  const away = { ...INITIAL_SCROLL_STATE, following: false };
  assert.equal(reduceScroll(away, { metrics: at(BOTTOM), previousTop: 1800, userInitiated: false }).following, false);
  const anchored = reduceNewTurn(INITIAL_SCROLL_STATE);
  const programmatic = reduceScroll(anchored, { metrics: at(BOTTOM), previousTop: 2300, userInitiated: false });
  assert.equal(programmatic.anchored, true);
});

test("3/4. the control appears only beyond ~120px and hides at the bottom", () => {
  const state = { ...INITIAL_SCROLL_STATE, following: false };
  assert.equal(distanceFromBottom(at(BOTTOM - NEAR_BOTTOM_PX)), NEAR_BOTTOM_PX);
  assert.equal(reduceScroll(state, { metrics: at(BOTTOM - 60), previousTop: BOTTOM - 60, userInitiated: true }).showLatest, false);
  assert.equal(reduceScroll(state, { metrics: at(BOTTOM - 121), previousTop: BOTTOM - 121, userInitiated: true }).showLatest, true);
  assert.equal(reduceScroll(state, { metrics: at(BOTTOM), previousTop: BOTTOM - 200, userInitiated: true }).showLatest, false);
});

test("5. the ↓ control returns to the latest message and re-enables follow", () => {
  const away = { following: false, anchored: true, showLatest: true, unread: true };
  assert.deepEqual(reduceJumpToLatest(away), { following: true, anchored: false, showLatest: false, unread: false });
  assert.match(orbSource, /onClick=\{\(\) => scrollToLatest\(\)\}/);
  assert.match(orbSource, /const scrollToLatest = useCallback\(\(behavior = prefersReducedMotion\(\) \? "auto" : "smooth"\)/);
  assert.match(orbSource, /anchorMessageId\.current = null;\s*commitScrollState\(reduceJumpToLatest\(scrollState\.current\)\);/);
});

test("6/7. unread appears when content arrives out of view and clears at the bottom", () => {
  const away = { ...INITIAL_SCROLL_STATE, following: false };
  const grown = reduceContentGrowth(away, at(1500));
  assert.equal(grown.unread, true);
  assert.equal(grown.showLatest, true);
  assert.equal(reduceContentGrowth(INITIAL_SCROLL_STATE, at(BOTTOM)).unread, false);
  const cleared = reduceScroll(grown, { metrics: at(BOTTOM - 5), previousTop: 2200, userInitiated: true });
  assert.equal(cleared.unread, false);
});

test("8. reading older content is never interrupted by auto-scroll", () => {
  const reading = reduceScroll(INITIAL_SCROLL_STATE, { metrics: at(900), previousTop: 1400, userInitiated: true });
  const afterGrowth = reduceContentGrowth(reading, at(900, 3600));
  assert.equal(afterGrowth.following, false);
  // followNow refuses to move when not following, and never moves upward.
  assert.match(orbSource, /if \(!node \|\| !metrics \|\| !scrollState\.current\.following\) return;/);
  assert.equal(followTarget({ metrics: at(900), anchorTop: 200 }), 900);
});

test("long answers: follow while short, then hold the user's message at the top", () => {
  // User message starts at 2000px. A short answer still fits: follow to bottom.
  assert.equal(followTarget({ metrics: at(1500, 2500), anchorTop: 2000 }), 1900);
  // Once the answer outgrows the view, stop at the anchor instead of the bottom.
  assert.equal(followTarget({ metrics: at(1900, 4000), anchorTop: 2000 }), 2000 - ANCHOR_OFFSET_PX);
  assert.equal(followTarget({ metrics: at(0, 4000), anchorTop: null }), 3400);
  assert.match(orbSource, /anchorMessageId\.current = retry\s*\? messages\.find\(\(item\) => item\.id === retry\.assistantId\)\?\.reply_to_message_id \|\| null\s*: optimisticUserId;/);
  assert.match(orbSource, /commitScrollState\(reduceNewTurn\(scrollState\.current\)\);/);
  assert.doesNotMatch(orbSource, /scrollIntoView/);
});

test("the control has no fixed offset and sits on the composer's top edge", () => {
  assert.doesNotMatch(cssSource, /orb-jump-latest\{[^}]*bottom:6\.\d+rem/);
  assert.match(cssSource, /\.orb-jump-latest\{position:absolute;bottom:calc\(100% \+ \.25rem\);left:50%[^}]*width:44px;height:44px/);
  assert.match(cssSource, /\.orb-jump-latest::before\{content:"";position:absolute;inset:4px;/);
  const shell = orbSource.indexOf('<div className="orb-composer-shell">');
  const control = orbSource.indexOf('className={`orb-jump-latest');
  assert.ok(shell > 0 && control > shell, "control rendered inside the composer shell");
  assert.match(orbSource, /aria-label=\{latestControl\.unread \? "Ir al último mensaje, hay contenido nuevo" : "Ir al último mensaje"\}/);
  assert.doesNotMatch(orbSource, /Ir al mensaje más reciente/);
  assert.match(cssSource, /@media\(prefers-reduced-motion:reduce\)\{\.orb-jump-latest\{animation:none\}/);
});

test("9/10/11. composer keeps focus while Orb responds (M3); sending blocked; draft kept", () => {
  const textarea = orbSource.match(/<textarea [\s\S]*?aria-label="Mensaje para Orb" \/>/)?.[0] || "";
  assert.ok(textarea);
  assert.doesNotMatch(textarea, /disabled=/);
  assert.match(textarea, /readOnly=\{sending\}/);
  assert.match(orbSource, /<button type="submit" disabled=\{sending \|\| !draft\.trim\(\)\}/);
  assert.match(orbSource, /if \(!content \|\| sending \|\| !session\) return;/);
  // A retry never wipes what the user is typing; starter prompts only fill it.
  assert.match(orbSource, /if \(!retry\) setDraft\(""\);/);
  assert.doesNotMatch(orbSource, /void sendMessage\(suggestion\)/);
});

test("12/13. IME composition never sends; Shift+Enter stays a newline", () => {
  assert.equal(shouldSubmitOnEnter({ key: "Enter" }), true);
  assert.equal(shouldSubmitOnEnter({ key: "Enter", shiftKey: true }), false);
  assert.equal(shouldSubmitOnEnter({ key: "Enter", isComposing: true }), false);
  assert.equal(shouldSubmitOnEnter({ key: "Enter", nativeEvent: { isComposing: true } }), false);
  assert.equal(shouldSubmitOnEnter({ key: "Enter", keyCode: 229 }), false);
  assert.equal(shouldSubmitOnEnter({ key: "a" }), false);
  assert.match(orbSource, /if \(!shouldSubmitOnEnter\(event\)\) return;\s*event\.preventDefault\(\);/);
});

test("14. focus returns to the composer without stealing deliberate focus", () => {
  const textarea = { tag: "textarea" };
  const sendButton = { tag: "button" };
  const body = { tag: "body" };
  const elsewhere = { tag: "a" };
  const composer = { contains: (node) => node === textarea || node === sendButton, querySelector: () => textarea };
  const ask = (activeElement, coarsePointer = false) => shouldRestoreComposerFocus({ activeElement, body, composer, coarsePointer });
  assert.equal(ask(body), true);
  assert.equal(ask(null), true);
  assert.equal(ask(sendButton), true);
  assert.equal(ask(textarea), false);
  assert.equal(ask(elsewhere), false);
  assert.equal(ask(body, true), false, "no keyboard pop-up on touch devices");
  assert.match(orbSource, /if \(wasSending\.current && !sending\) restoreComposerFocus\(\);/);
  assert.match(orbSource, /textareaRef\.current\?\.focus\(\{ preventScroll: true \}\)/);
});

test("15. unchanged rows receive identical props while another message streams", () => {
  const proposals = [{ id: "p1", user_message_id: "u1" }, { id: "p2", user_message_id: "u1" }, { id: "p3", user_message_id: "u2" }];
  const groups = groupByUserMessage(proposals);
  const before = [
    { id: "u1", role: "user", content: "Hola" },
    { id: "a1", role: "assistant", reply_to_message_id: "u1", content: "Respuesta" },
    { id: "u3", role: "user", content: "Otra" },
    { id: "a3", role: "assistant", reply_to_message_id: "u3", content: "" },
  ];
  const after = appendAssistantDelta(before, "a3", "Nuevo texto");
  // Message objects and proposal lists keep their identity for unchanged rows,
  // so React.memo's shallow comparison skips them.
  for (const index of [0, 1, 2]) {
    assert.equal(after[index], before[index]);
    assert.equal(proposalsForMessage(groups, after[index]), proposalsForMessage(groups, before[index]));
  }
  assert.notEqual(after[3], before[3]);
  assert.deepEqual(proposalsForMessage(groups, before[1]).map((row) => row.id), ["p1", "p2"]);
  assert.equal(proposalsForMessage(groups, before[0]), EMPTY_LIST);
  assert.equal(proposalsForMessage(groups, before[3]), EMPTY_LIST);
  assert.ok(Object.isFrozen(EMPTY_LIST));

  const row = orbSource.match(/<OrbMessage key=\{message\.id\}[^\n]*\/>/)?.[0] || "";
  assert.ok(row);
  assert.doesNotMatch(row, /\.filter\(|=\{\[\]\}|=>/);
  assert.match(row, /onConfirmProposal=\{onConfirmProposal\}/);
  assert.match(orbSource, /const onConfirmProposal = useCallback\(\(proposal\) => actionHandlers\.current\?\.confirmProposal\(proposal\), \[\]\);/);
  assert.match(orbSource, /const actionProposalGroups = useMemo\(\(\) => groupByUserMessage\(proposals\), \[proposals\]\);/);
  assert.match(orbSource, /const OrbMessage = memo\(function OrbMessage/);
});

test("16. completed markdown is not re-parsed on each delta flush", () => {
  assert.match(markdownSource, /const blocks = useMemo\(\(\) => parseOrbMarkdown\(children\), \[children\]\);/);
  assert.match(markdownSource, /export default memo\(OrbMarkdown\);/);
});

test("scroll intent comes only from real user input", () => {
  assert.match(orbSource, /onWheel=\{markUserScrollIntent\} onTouchStart=\{markUserScrollIntent\}/);
  assert.match(orbSource, /onPointerDown=\{markUserScrollIntent\} onKeyDown=\{markUserScrollIntent\}/);
});
