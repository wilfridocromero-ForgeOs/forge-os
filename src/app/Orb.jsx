import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { AlertCircle, Archive, ArchiveRestore, ArrowDown, Check, Ellipsis, Info, LoaderCircle, Menu, MessageSquareText, Pencil, Plus, RefreshCw, RotateCcw, Search, Send, Sparkles, Undo2, X } from "lucide-react";

import { useAuth } from "../Context/AuthContext";
import { useBusinessExperience } from "../features/organization-onboarding/useBusinessExperience";
import { businessWelcome } from "../features/organization-onboarding/businessExperience.js";
import { supabase } from "../lib/supabase";
import OrbMarkdown from "../features/orb/OrbMarkdown";
import OrbActionProposal from "../features/orb/OrbActionProposal";
import OrbSphere from "../features/orb/OrbSphere";
import OrbPresence from "../features/orb/OrbPresence";
import OrbCopyButton from "../features/orb/OrbCopyButton";
import { countPendingApprovals, derivePresence, lastAssistantStatus } from "../features/orb/orbPresenceState";
import { completedActionEntityId } from "../features/orb/orbProposalModel";
import { assistantFailureAction, describeAssistantFailure, friendlyError, isNetworkFailure, proposalActionErrorMessage, requestErrorMessage } from "../features/orb/orbRequest";
import { markUnfinishedAssistantMessages, normalizeOrbMessages, reconcileCompletedAssistant } from "../features/orb/orbMessageOrder";
import { loadConversationSnapshot, loadSecondarySnapshot, secondaryNotice } from "../features/orb/orbConversationLoad";
import { useOrbKeyboardResize } from "../features/orb/orbViewport";
import { draftConversationKey, NEW_CONVERSATION_DRAFT, orbDraftStore } from "../features/orb/orbDrafts";
import { deriveOrbSurfaceFromSearch } from "../features/orb/orbSurfaceContext";
import { orbDiscoveryTarget, readOrbReturnConversation } from "../features/orb/orbDiagnosticHandoff";
import {
  appendAssistantDelta,
  beginAssistantRetry,
  failAssistantStream,
  finishAssistantStream,
  preserveInterruptedPartials,
  reconcileAssistantStart,
} from "../features/orb/orbStream";
import {
  INITIAL_SCROLL_STATE,
  ORB_STARTER_PROMPTS,
  USER_SCROLL_INTENT_MS,
  canCopyAssistantMessage,
  followTarget,
  groupConversationsByRecency,
  groupByUserMessage,
  prefersReducedMotion,
  proposalsForMessage,
  reduceContentGrowth,
  reduceJumpToLatest,
  reduceNewTurn,
  reduceScroll,
  shouldRestoreComposerFocus,
  shouldSubmitOnEnter,
} from "../features/orb/orbConversationView";
import { cancelOrbActionProposal, confirmOrbActionProposal, createOrbConversation, listOrbArchivedConversations, renameOrbConversation, setOrbConversationStatus, listOrbActionProposals, listOrbConversations, listOrbMessages, streamOrbMessage } from "../services/OrbService";
import { ARCHIVE_UNDO_MS, conversationManagementError, conversationScope, emptyHistoryMessage, filterConversationsByTitle, historyResultsAnnouncement, insertConversation, mergeConfirmedChanges, normalizeConversationTitle, removeConversation, replaceConversation, restoreConversation, titleValidationMessage } from "../features/orb/orbConversationManagement";
import "./Orb.css";

const orbLoaders = {
  messages: listOrbMessages,
  actions: listOrbActionProposals,
};

const ACTIVE_CONVERSATION_PREFIX = "orvesen-orb-active-conversation";
const COMPACT_LAYOUT_QUERY = "(max-width: 1023px)";

function subscribeToCompactLayout(onChange) {
  const query = window.matchMedia(COMPACT_LAYOUT_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

// The conversation list is an off-canvas drawer below 1024px.
function useCompactLayout() {
  return useSyncExternalStore(
    subscribeToCompactLayout,
    () => window.matchMedia(COMPACT_LAYOUT_QUERY).matches,
    () => false,
  );
}

const OrbMessage = memo(function OrbMessage({ message, sending, onRetry, onRefresh, proposals, onConfirmProposal, onCancelProposal, onRequestProposalChanges }) {
  const failureAction = assistantFailureAction(message.error_code);
  const failure = message.displayStatus === "failed" ? describeAssistantFailure(message) : null;
  // A retry keeps the interrupted text visible until new output arrives.
  const retrying = message.displayStatus === "streaming" && !message.content && Boolean(message.staleContent);
  const visibleContent = message.content || (retrying ? message.staleContent : "");
  const stateClass = failure?.interrupted ? " is-interrupted" : retrying ? " is-retrying" : "";
  return <article id={`orb-message-${message.id}`} className={`orb-message orb-message-${message.role}${stateClass}`}>
    <div className="orb-message-label">{message.role === "assistant" ? "Orb" : "Tú"}</div>
    <div className="orb-message-content">{visibleContent ? (message.role === "assistant" ? <OrbMarkdown>{visibleContent}</OrbMarkdown> : visibleContent) : message.displayStatus === "streaming" ? <span className="orb-thinking"><span>Orb está pensando</span><i /><i /><i /></span> : null}</div>
    {retrying ? <div className="orb-message-status" role="status"><LoaderCircle className="orb-spin" size={13} /> Reintentando…</div> : null}
    {canCopyAssistantMessage(message) ? <OrbCopyButton content={message.content} /> : null}
    {/* Failures are shown here only (never also in the banner). Streamed text
        that arrived before the failure stays visible and is labelled. */}
    {message.displayStatus === "failed" ? <div className="orb-message-error" role="status">{failure.label ? <strong>{failure.label}</strong> : null}<span>{failure.text}</span>{failureAction === "retry"
      ? <button onClick={() => onRetry(message)} disabled={sending} type="button"><RotateCcw size={13} /> Reintentar</button>
      : failureAction === "refresh" ? <button onClick={onRefresh} disabled={sending} type="button"><RefreshCw size={13} /> Actualizar</button> : null}</div> : null}
    {message.displayStatus === "unfinished" ? <div className="orb-message-unfinished"><span>Esta respuesta todavía no ha terminado.</span><button type="button" onClick={onRefresh} disabled={sending}><RefreshCw size={13} /> Actualizar</button><button type="button" onClick={() => onRetry(message)} disabled={sending}><RotateCcw size={13} /> Reintentar</button></div> : null}
    {proposals?.map((proposal) => <OrbActionProposal key={proposal.id} proposal={proposal} onConfirm={onConfirmProposal} onCancel={onCancelProposal} onRequestChanges={onRequestProposalChanges} />)}
  </article>;
});

export function OrbExperience(props) {
  const { session, organization, identityStatus } = useAuth();
  const scope = conversationScope({ userId: session?.user?.id, organizationId: organization?.id });
  if (identityStatus !== "authorized" || !scope) return null;
  return <ScopedOrbExperience key={scope} {...props} />;
}

function ScopedOrbExperience({ surfaceOverride = null, mode = "page", onVisualStateChange = null }) {
  const [searchParams] = useSearchParams();
  const { state: routeState } = useLocation();
  const { session, organization, canAccess } = useAuth();
  const { isBusiness, isBarber, businessName } = useBusinessExperience();
  const starterPrompts = isBusiness ? businessWelcome(isBarber, canAccess) : ORB_STARTER_PROMPTS;
  const userId = session?.user?.id;
  const organizationId = organization?.id;
  const managementScope = conversationScope({ userId, organizationId });
  const routeSurface = useMemo(() => deriveOrbSurfaceFromSearch(searchParams), [searchParams]);
  const surface = surfaceOverride || routeSurface;
  const [conversations, setConversations] = useState([]);
  const ACTIVE_CONVERSATION_KEY = ACTIVE_CONVERSATION_PREFIX + ":" + managementScope;
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [proposals, setProposals] = useState([]);
  const [draft, setDraft] = useState("");
  // M5.3: conversation keys (in this scope) that hold a saved draft.
  const [draftKeys, setDraftKeys] = useState(() => new Set());
  const [loading, setLoading] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  // Secondary Goal Engine views that failed to load; never a message failure.
  const [notice, setNotice] = useState("");
  const [errorAction, setErrorAction] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  // M5.1 conversation management: rename, archive and a 6 s undo offer.
  const [conversationMenuId, setConversationMenuId] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [conversationOps, setConversationOps] = useState({});
  const [historyStatus, setHistoryStatus] = useState(null);
  const [archiveUndo, setArchiveUndo] = useState(null);
  // M5.2: title search, Activas/Archivadas filter and the archived list,
  // bound to the user and organization that loaded it.
  const [historyFilter, setHistoryFilter] = useState("active");
  const [historySearch, setHistorySearch] = useState("");
  const [archivedView, setArchivedView] = useState({ scope: null, status: "idle", rows: [] });
  const [announcement, setAnnouncement] = useState("");
  const [turnJustCompleted, setTurnJustCompleted] = useState(false);
  const compactLayout = useCompactLayout();
  const historyGroupId = useId();
  const [actionVisualState, setActionVisualState] = useState("resting");
  const [latestControl, setLatestControl] = useState({ showLatest: false, unread: false });
  const scrollRef = useRef(null);
  const textareaRef = useRef(null);
  const composerRef = useRef(null);
  const requestController = useRef(null);
  const skipNextMessageLoad = useRef(false);
  const scrollState = useRef(INITIAL_SCROLL_STATE);
  const anchorMessageId = useRef(null);
  const lastUserScrollIntent = useRef(0);
  const touchScrolling = useRef(false);
  const initialScroll = useRef(false);
  const previousScrollTop = useRef(0);
  const followTimer = useRef(null);
  const deltaTimer = useRef(null);
  const pendingDeltas = useRef(new Map());
  const retryHandler = useRef(null);
  const actionHandlers = useRef(null);
  const completeTimer = useRef(null);
  const turnCompleteTimer = useRef(null);
  const historyRef = useRef(null);
  const historyToggleRef = useRef(null);
  const interruptedPartials = useRef(new Map());
  const hasConversation = Boolean(activeConversationId || messages.length);
  const sendingRef = useRef(false);
  const activeConversationRef = useRef(activeConversationId);
  const connectivityError = useRef(false);
  const conversationsRef = useRef(conversations);
  const conversationOpsRef = useRef(new Map());
  const confirmedConversationChanges = useRef(new Map());
  const archiveUndoTimer = useRef(null);
  const renameInputRef = useRef(null);
  const newChatRef = useRef(null);
  const archivedRequestSeq = useRef(0);
  const historySearchRef = useRef(null);
  // Which scope and conversation the composer text belongs to. Writes always
  // go to this key, so async work finishing later can never move a draft.
  const draftKeyRef = useRef({ scope: null, key: draftConversationKey(activeConversationId) });
  const draftRef = useRef(draft);
  const scopeRef = useRef(managementScope);

  useOrbKeyboardResize(mode === "page");

  useEffect(() => { sendingRef.current = sending; }, [sending]);
  useEffect(() => { activeConversationRef.current = activeConversationId; }, [activeConversationId]);
  useEffect(() => { conversationsRef.current = conversations; }, [conversations]);
  useEffect(() => { draftRef.current = draft; }, [draft]);
  // Another user or organization: confirmed local changes no longer apply and
  // an undo offer made before is hidden and refused (see undoArchive).
  useEffect(() => {
    scopeRef.current = managementScope;
    confirmedConversationChanges.current.clear();
  }, [managementScope]);
  // The undo timer only expires the offer; it never performs an update.
  useEffect(() => () => { if (archiveUndoTimer.current) window.clearTimeout(archiveUndoTimer.current); }, []);
  useEffect(() => { if (renaming?.id) renameInputRef.current?.focus(); }, [renaming?.id]);

  // M5.3 drafts. Typing writes to the current key immediately.
  function updateDraft(text) {
    setDraft(text);
    rememberDraft(text);
  }

  function rememberDraft(text) {
    const { scope, key } = draftKeyRef.current;
    orbDraftStore.write(scope, key, text);
    const present = Boolean(text.trim());
    setDraftKeys((current) => {
      if (current.has(key) === present) return current;
      const next = new Set(current);
      if (present) next.add(key); else next.delete(key);
      return next;
    });
  }

  // The user opened another conversation: its own draft (or nothing) is shown.
  function showDraftFor(conversationId) {
    const { scope } = draftKeyRef.current;
    const key = draftConversationKey(conversationId);
    draftKeyRef.current = { scope, key };
    setDraft(orbDraftStore.read(scope, key));
  }

  // The conversation changed without the user choosing it (created on send,
  // archived while open, reopened by undo, removed elsewhere): the composer
  // text follows, but a newer draft already stored there is never replaced.
  function carryDraftTo(conversationId) {
    const { scope, key: fromKey } = draftKeyRef.current;
    const toKey = draftConversationKey(conversationId);
    const text = orbDraftStore.retarget(scope, fromKey, toKey, draftRef.current);
    draftKeyRef.current = { scope, key: toKey };
    setDraft(text);
    setDraftKeys(orbDraftStore.keys(scope));
  }

  function clearCurrentDraft() {
    const { scope, key } = draftKeyRef.current;
    orbDraftStore.clear(scope, key);
    setDraftKeys(orbDraftStore.keys(scope));
  }

  // Another user or organization (or the first resolved identity after a
  // reload): only that scope's draft for the open conversation is shown.
  useEffect(() => {
    if (draftKeyRef.current.scope === managementScope) return;
    orbDraftStore.flush();
    const key = draftConversationKey(activeConversationRef.current);
    draftKeyRef.current = { scope: managementScope, key };
    setDraft(orbDraftStore.read(managementScope, key));
    setDraftKeys(orbDraftStore.keys(managementScope));
  }, [managementScope]);

  useEffect(() => {
    if (draftKeyRef.current.key === draftConversationKey(activeConversationId)) return;
    carryDraftTo(activeConversationId);
  }, [activeConversationId]);

  // Device persistence (when enabled) is written before Chrome backgrounds or
  // discards the page.
  useEffect(() => {
    const flush = () => { if (document.visibilityState !== "visible") orbDraftStore.flush(); };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", orbDraftStore.flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", orbDraftStore.flush);
      orbDraftStore.flush();
    };
  }, []);

  useEffect(() => {
    onVisualStateChange?.(sending ? "thinking" : actionVisualState);
  }, [actionVisualState, onVisualStateChange, sending]);

  const showError = useCallback((text, { action = null, connectivity = false } = {}) => {
    setError(text);
    setErrorAction(action);
    connectivityError.current = connectivity;
  }, []);

  const commitScrollState = useCallback((next) => {
    scrollState.current = next;
    setLatestControl((current) => current.showLatest === next.showLatest && current.unread === next.unread
      ? current
      : { showLatest: next.showLatest, unread: next.unread });
  }, []);

  const readMetrics = useCallback(() => {
    const node = scrollRef.current;
    return node ? { scrollTop: node.scrollTop, scrollHeight: node.scrollHeight, clientHeight: node.clientHeight } : null;
  }, []);

  // Top of the anchored message inside the scroll container, or undefined when
  // the anchored element is no longer rendered (auto-follow then holds still).
  const anchorTop = useCallback(() => {
    const node = scrollRef.current;
    if (!node || !scrollState.current.anchored || !anchorMessageId.current) return null;
    const element = node.querySelector(`[id="orb-message-${anchorMessageId.current}"]`);
    if (!element) return undefined;
    return element.getBoundingClientRect().top - node.getBoundingClientRect().top + node.scrollTop;
  }, []);

  const followNow = useCallback((behavior = "auto") => {
    const node = scrollRef.current;
    const metrics = readMetrics();
    if (!node || !metrics || !scrollState.current.following) return;
    const anchor = anchorTop();
    if (anchor === undefined) return;
    const top = followTarget({ metrics, anchorTop: anchor });
    if (top > metrics.scrollTop + 1) node.scrollTo({ top, behavior });
    previousScrollTop.current = node.scrollTop;
  }, [anchorTop, readMetrics]);

  const scrollToLatest = useCallback((behavior = prefersReducedMotion() ? "auto" : "smooth") => {
    anchorMessageId.current = null;
    commitScrollState(reduceJumpToLatest(scrollState.current));
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTo({ top: node.scrollHeight, behavior });
    previousScrollTop.current = node.scrollTop;
  }, [commitScrollState]);

  const resetScrollState = useCallback(() => {
    anchorMessageId.current = null;
    commitScrollState(INITIAL_SCROLL_STATE);
  }, [commitScrollState]);

  const stopScheduledFollow = useCallback(() => {
    if (followTimer.current) window.clearTimeout(followTimer.current);
    followTimer.current = null;
  }, []);

  const scheduleFollowLatest = useCallback(() => {
    if (followTimer.current) return;
    followTimer.current = window.setTimeout(() => {
      followTimer.current = null;
      followNow("auto");
      const metrics = readMetrics();
      if (metrics) commitScrollState(reduceContentGrowth(scrollState.current, metrics));
    }, 80);
  }, [commitScrollState, followNow, readMetrics]);

  const restoreComposerFocus = useCallback(() => {
    window.requestAnimationFrame(() => {
      const shouldRestore = shouldRestoreComposerFocus({
        activeElement: document.activeElement,
        body: document.body,
        composer: composerRef.current,
        coarsePointer: Boolean(window.matchMedia?.("(pointer: coarse)").matches),
      });
      if (shouldRestore) textareaRef.current?.focus({ preventScroll: true });
    });
  }, []);

  const flushPendingDeltas = useCallback(() => {
    if (deltaTimer.current) window.clearTimeout(deltaTimer.current);
    deltaTimer.current = null;
    const entries = [...pendingDeltas.current.entries()];
    pendingDeltas.current.clear();
    if (!entries.length) return;
    setMessages((current) => entries.reduce(
      (next, [assistantId, delta]) => appendAssistantDelta(next, assistantId, delta),
      current,
    ));
    scheduleFollowLatest();
  }, [scheduleFollowLatest]);

  const queueAssistantDelta = useCallback((assistantId, delta) => {
    if (!delta) return;
    pendingDeltas.current.set(
      assistantId,
      `${pendingDeltas.current.get(assistantId) || ""}${delta}`,
    );
    if (!deltaTimer.current) {
      deltaTimer.current = window.setTimeout(flushPendingDeltas, 40);
    }
  }, [flushPendingDeltas]);

  const discardPendingDeltas = useCallback(() => {
    if (deltaTimer.current) window.clearTimeout(deltaTimer.current);
    deltaTimer.current = null;
    pendingDeltas.current.clear();
  }, []);

  const handleRetry = useCallback((message) => {
    retryHandler.current?.(message);
  }, []);

  const loadConversations = useCallback(async () => {
    const requestedAt = Date.now();
    const rows = mergeConfirmedChanges(await listOrbConversations(), confirmedConversationChanges.current, { requestedAt });
    setConversations(rows);
    setActiveConversationId((current) => {
      if (!current || rows.some((conversation) => conversation.id === current)) return current;
      localStorage.removeItem(ACTIVE_CONVERSATION_KEY);
      return null;
    });
    return rows;
  }, []);

  const loadProposals = useCallback(async (conversationId) => {
    if (!conversationId) { setProposals([]); return []; }
    const rows = await listOrbActionProposals(conversationId);
    setProposals(rows);
    return rows;
  }, []);

  // Server rows replace the view; text streamed before a failure lives only in
  // this session, so it is re-applied on top of every server copy.
  const fromServer = useCallback((rows) =>
    preserveInterruptedPartials(markUnfinishedAssistantMessages(normalizeOrbMessages(rows)), interruptedPartials.current), []);

  useEffect(() => {
    let active = true;
    const requestedAt = Date.now();
    const returnConversation = mode === "page" ? readOrbReturnConversation(supabase, routeState, { userId, organizationId }) : null;
    Promise.all([listOrbConversations(), returnConversation]).then(([serverRows, requestedConversation]) => {
      if (!active) return;
      const rows = mergeConfirmedChanges(serverRows, confirmedConversationChanges.current, { requestedAt });
      setConversations(rows);
      setActiveConversationId((current) => {
        if (requestedConversation && rows.some((row) => row.id === requestedConversation)) return requestedConversation;
        const preferred = current || localStorage.getItem(ACTIVE_CONVERSATION_KEY);
        return preferred && rows.some((item) => item.id === preferred) ? preferred : null;
      });
    }).catch((requestError) => active && showError(requestErrorMessage(requestError, "No se pudieron cargar tus conversaciones."), { connectivity: isNetworkFailure(requestError) })).finally(() => active && setLoading(false));
    return () => { active = false; requestController.current?.abort(); };
  }, [ACTIVE_CONVERSATION_KEY, mode, organizationId, routeState, showError, userId]);

  useEffect(() => { if (!error) setErrorAction(null); }, [error]);

  // Applies the secondary views that loaded. When `keepOnFailure` is set
  // (refreshing the same conversation) a failed source keeps its last rows.
  const applySecondary = useCallback(({ secondary, unavailable }, keepOnFailure) => {
    if (secondary.actions || !keepOnFailure) setProposals(secondary.actions || []);
    setNotice(secondaryNotice(unavailable));
  }, []);

  // Read-only refresh: never calls the model and never runs while a turn is
  // streaming in this view.
  const refreshConversation = useCallback(async (conversationId = activeConversationRef.current) => {
    if (!conversationId || sendingRef.current) return null;
    const snapshot = await loadConversationSnapshot(conversationId, orbLoaders);
    if (conversationId !== activeConversationRef.current || sendingRef.current) return null;
    if (snapshot.messagesError) {
      showError(requestErrorMessage(snapshot.messagesError, "No se pudo actualizar la conversación."), {
        action: { label: "Volver a cargar", run: () => void refreshConversation(conversationId).catch(() => {}) },
        connectivity: isNetworkFailure(snapshot.messagesError),
      });
    } else {
      setMessages(fromServer(snapshot.messages));
      if (connectivityError.current) showError("");
    }
    applySecondary(snapshot, true);
    return snapshot;
  }, [applySecondary, fromServer, showError]);

  const handleRefresh = useCallback(() => {
    setError("");
    void refreshConversation().catch(() => {});
  }, [refreshConversation]);

  // Returning from background or regaining the network re-reads the persisted
  // conversation, so a reply finished (or failed) meanwhile is shown as such.
  useEffect(() => {
    const resume = () => {
      if (document.visibilityState === "hidden") return;
      void refreshConversation().catch(() => {});
    };
    const online = () => {
      if (connectivityError.current) showError("");
      resume();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("online", online);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("online", online);
    };
  }, [refreshConversation, showError]);

  useEffect(() => () => {
    stopScheduledFollow();
    discardPendingDeltas();
    if (completeTimer.current) window.clearTimeout(completeTimer.current);
    window.clearTimeout(turnCompleteTimer.current);
  }, [discardPendingDeltas, stopScheduledFollow]);

  useEffect(() => {
    if (!activeConversationId) return undefined;
    if (skipNextMessageLoad.current) { skipNextMessageLoad.current = false; return undefined; }
    let active = true;
    initialScroll.current = true;
    setLoadingMessages(true); setError(""); setNotice("");
    localStorage.setItem(ACTIVE_CONVERSATION_KEY, activeConversationId);
    const conversationId = activeConversationId;
    loadConversationSnapshot(conversationId, orbLoaders).then((snapshot) => {
      if (!active) return;
      if (snapshot.messagesError) {
        setMessages([]);
        showError(requestErrorMessage(snapshot.messagesError, "No se pudo cargar esta conversación."), {
          action: { label: "Volver a cargar", run: () => void refreshConversation(conversationId).catch(() => {}) },
          connectivity: isNetworkFailure(snapshot.messagesError),
        });
      } else {
        setMessages(fromServer(snapshot.messages));
      }
      applySecondary(snapshot, false);
    }).finally(() => active && setLoadingMessages(false));
    return () => { active = false; };
  }, [activeConversationId, applySecondary, fromServer, refreshConversation, showError]);

  // When the message area shrinks (keyboard, rotation, toolbar) while the user
  // follows the latest reply, keep the newest text above the composer. Follow
  // still respects the turn anchor, so a long answer keeps its reading position.
  useEffect(() => {
    const node = scrollRef.current;
    if (!node || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => followNow("auto"));
    observer.observe(node);
    return () => observer.disconnect();
  }, [activeConversationId, hasConversation, followNow]);

  useLayoutEffect(() => {
    if (loadingMessages || !initialScroll.current) return;
    initialScroll.current = false;
    scrollToLatest("auto");
  }, [loadingMessages, messages, scrollToLatest]);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 160)}px`;
  }, [draft]);

  // Wheel, touch, pointer (scrollbar) and keys mark a scroll as the user's own;
  // auto-follow scrolls never change follow mode.
  function markUserScrollIntent(event) {
    lastUserScrollIntent.current = performance.now();
    if (event.type === "touchstart") touchScrolling.current = true;
    if (event.type === "touchend" || event.type === "touchcancel") touchScrolling.current = false;
  }

  function handleScroll() {
    const metrics = readMetrics();
    if (!metrics) return;
    const userInitiated = touchScrolling.current ||
      performance.now() - lastUserScrollIntent.current < USER_SCROLL_INTENT_MS;
    const next = reduceScroll(scrollState.current, { metrics, previousTop: previousScrollTop.current, userInitiated });
    if (!next.following) stopScheduledFollow();
    if (!next.anchored) anchorMessageId.current = null;
    commitScrollState(next);
    previousScrollTop.current = metrics.scrollTop;
  }

  function openHistory() {
    setHistoryOpen(true);
    window.requestAnimationFrame(() => historyRef.current?.querySelector("button:not([disabled])")?.focus());
  }

  function closeHistory() {
    setHistoryOpen(false);
    if (compactLayout) historyToggleRef.current?.focus();
  }

  // While the compact drawer is open: Escape closes it and Tab stays inside.
  function handleHistoryKeyDown(event) {
    if (!compactLayout || !historyOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeHistory();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...historyRef.current.querySelectorAll("button:not([disabled]), input:not([disabled])")];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  function startNewConversation() {
    if (sending) return;
    resetScrollState();
    showDraftFor(null);
    setActiveConversationId(null); localStorage.removeItem(ACTIVE_CONVERSATION_KEY);
    setMessages([]); setProposals([]); setError(""); setNotice(""); closeHistory();
  }

  function selectConversation(id) {
    if (sending) return;
    resetScrollState();
    showDraftFor(id);
    setActiveConversationId(id); closeHistory(); setError("");
  }

  // One rename/archive/restore per conversation at a time; a second tap while
  // one is in flight is ignored instead of sent again.
  function beginConversationOp(id, op) {
    if (conversationOpsRef.current.has(id)) return false;
    conversationOpsRef.current.set(id, op);
    setConversationOps((current) => ({ ...current, [id]: op }));
    return true;
  }

  function endConversationOp(id) {
    conversationOpsRef.current.delete(id);
    setConversationOps((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  function rememberConfirmedChange(row) {
    confirmedConversationChanges.current.set(row.id, { title: row.title, status: row.status, updated_at: row.updated_at, row, confirmedAt: Date.now() });
  }

  function focusConversationOptions(id) {
    window.requestAnimationFrame(() => document.getElementById(`${historyGroupId}-options-${id}`)?.focus());
  }

  function toggleConversationMenu(id) {
    setHistoryStatus(null); setRenaming(null);
    setConversationMenuId((current) => current === id ? null : id);
  }

  function handleConversationMenuKeyDown(event, id) {
    if (event.key !== "Escape") return;
    event.preventDefault(); event.stopPropagation();
    setConversationMenuId(null);
    focusConversationOptions(id);
  }

  function startRename(conversation) {
    setConversationMenuId(null); setHistoryStatus(null);
    setRenaming({ id: conversation.id, draft: conversation.title || "", error: "" });
  }

  function cancelRename(id) {
    setRenaming(null);
    focusConversationOptions(id);
  }

  async function submitRename(event) {
    event.preventDefault();
    if (!renaming) return;
    const { id } = renaming;
    const normalized = normalizeConversationTitle(renaming.draft);
    if (!normalized.ok) {
      setRenaming((current) => current?.id === id ? { ...current, error: titleValidationMessage(normalized.reason) } : current);
      return;
    }
    if (conversationsRef.current.find((item) => item.id === id)?.title === normalized.title) { cancelRename(id); return; }
    if (!beginConversationOp(id, "rename")) return;
    const scope = scopeRef.current;
    try {
      const row = await renameOrbConversation(id, normalized.title);
      if (scopeRef.current !== scope) return;
      rememberConfirmedChange(row);
      setConversations((current) => replaceConversation(current, row));
      setRenaming(null);
      setHistoryStatus({ tone: "info", text: "Conversación renombrada." });
      focusConversationOptions(id);
    } catch (requestError) {
      if (scopeRef.current !== scope) return;
      setRenaming((current) => current?.id === id
        ? { ...current, error: conversationManagementError(requestError, "No se pudo renombrar la conversación.") }
        : current);
    } finally { endConversationOp(id); }
  }

  // Archived conversations accept no new turns, so the view leaves an archived
  // open conversation; the draft being typed is kept.
  function leaveArchivedConversation() {
    resetScrollState();
    setActiveConversationId(null); localStorage.removeItem(ACTIVE_CONVERSATION_KEY);
    setMessages([]); setProposals([]); setError(""); setNotice("");
  }

  async function archiveConversation(conversation) {
    const { id } = conversation;
    setConversationMenuId(null); setHistoryStatus(null);
    if (sendingRef.current) {
      setHistoryStatus({ tone: "error", text: "Espera a que Orb termine de responder para archivar." });
      return;
    }
    if (!beginConversationOp(id, "archive")) return;
    const scope = scopeRef.current;
    try {
      // The server confirms first; on failure the list and the open
      // conversation stay exactly as they were.
      const row = await setOrbConversationStatus(id, "archived");
      if (scopeRef.current !== scope) return;
      rememberConfirmedChange(row);
      const { removed } = removeConversation(conversationsRef.current, id);
      setConversations((current) => removeConversation(current, id).conversations);
      setArchivedView((current) => current.scope === scope && current.status === "ready"
        ? { ...current, rows: insertConversation(current.rows, row, "archived") }
        : current);
      const wasActive = id === activeConversationRef.current;
      if (wasActive) leaveArchivedConversation();
      // The focused options button left the DOM with its row: keep focus in
      // the history (Escape and the focus trap keep working).
      window.requestAnimationFrame(() => newChatRef.current?.focus());
      if (archiveUndoTimer.current) window.clearTimeout(archiveUndoTimer.current);
      const offer = { id, removed, wasActive, scope, title: conversation.title || "Nueva conversación" };
      setArchiveUndo(offer);
      archiveUndoTimer.current = window.setTimeout(() => {
        archiveUndoTimer.current = null;
        setArchiveUndo((current) => current === offer ? null : current);
      }, ARCHIVE_UNDO_MS);
    } catch (requestError) {
      if (scopeRef.current !== scope) return;
      setHistoryStatus({ tone: "error", text: conversationManagementError(requestError, "No se pudo archivar la conversación.") });
    } finally { endConversationOp(id); }
  }

  async function undoArchive() {
    const offer = archiveUndo;
    if (!offer) return;
    // Made under another user or organization: refused, never applied.
    if (offer.scope !== scopeRef.current) { setArchiveUndo(null); return; }
    if (!beginConversationOp(offer.id, "restore")) return;
    if (archiveUndoTimer.current) window.clearTimeout(archiveUndoTimer.current);
    archiveUndoTimer.current = null;
    try {
      const row = await setOrbConversationStatus(offer.id, "active");
      if (scopeRef.current !== offer.scope) return;
      rememberConfirmedChange(row);
      setConversations((current) => restoreConversation(current, offer.removed, row));
      setArchivedView((current) => ({ ...current, rows: current.rows.filter((item) => item.id !== offer.id) }));
      setArchiveUndo(null);
      setHistoryStatus({ tone: "info", text: "Conversación restaurada." });
      focusConversationOptions(offer.id);
      if (offer.wasActive && !sendingRef.current && !activeConversationRef.current) {
        resetScrollState();
        setActiveConversationId(offer.id);
      }
    } catch (requestError) {
      setArchiveUndo(null);
      if (scopeRef.current !== offer.scope) return;
      setHistoryStatus({ tone: "error", text: conversationManagementError(requestError, "No se pudo deshacer el archivado.") });
    } finally { endConversationOp(offer.id); }
  }

  // Reloaded every time the Archivadas filter opens. Only the latest request,
  // made under the current user and organization, is applied.
  async function loadArchivedConversations() {
    const scope = scopeRef.current;
    if (!scope) return;
    const seq = ++archivedRequestSeq.current;
    const requestedAt = Date.now();
    setArchivedView((current) => ({ scope, status: "loading", rows: current.scope === scope ? current.rows : [] }));
    try {
      const rows = mergeConfirmedChanges(await listOrbArchivedConversations(), confirmedConversationChanges.current, { status: "archived", requestedAt });
      if (seq !== archivedRequestSeq.current || scopeRef.current !== scope) return;
      setArchivedView({ scope, status: "ready", rows });
    } catch (requestError) {
      if (seq !== archivedRequestSeq.current || scopeRef.current !== scope) return;
      setArchivedView({ scope, status: "error", rows: [], error: conversationManagementError(requestError, "No se pudieron cargar las conversaciones archivadas.") });
    }
  }

  function selectHistoryFilter(filter) {
    if (filter === historyFilter) return;
    setHistoryFilter(filter); setHistoryStatus(null); setConversationMenuId(null); setRenaming(null);
    if (filter === "archived") void loadArchivedConversations();
  }

  // Escape clears a search first; with an empty search the drawer handles it.
  function handleHistorySearchKeyDown(event) {
    if (event.key !== "Escape" || !historySearch) return;
    event.preventDefault(); event.stopPropagation();
    setHistorySearch("");
  }

  function clearHistorySearch() {
    setHistorySearch("");
    historySearchRef.current?.focus();
  }

  async function restoreArchivedConversation(conversation) {
    const { id } = conversation;
    setHistoryStatus(null);
    if (sendingRef.current) {
      setHistoryStatus({ tone: "error", text: "Espera a que Orb termine de responder para restaurar." });
      return;
    }
    if (!beginConversationOp(id, "restore")) return;
    const scope = scopeRef.current;
    try {
      // Confirmed by the server before it leaves the archived list.
      const row = await setOrbConversationStatus(id, "active");
      if (scopeRef.current !== scope) return;
      rememberConfirmedChange(row);
      const remaining = archivedViewRows().filter((item) => item.id !== id);
      const next = remaining[Math.min(archivedViewRows().findIndex((item) => item.id === id), remaining.length - 1)];
      setArchivedView((current) => ({ ...current, rows: current.rows.filter((item) => item.id !== id) }));
      setConversations((current) => insertConversation(current, row));
      setHistoryStatus({ tone: "info", text: `«${row.title || "Nueva conversación"}» se restauró y está en Activas.` });
      // The focused button left with its row: move to the next archived row,
      // or to the search field when the list is now empty.
      window.requestAnimationFrame(() => (next
        ? document.getElementById(`${historyGroupId}-restore-${next.id}`)
        : historySearchRef.current)?.focus());
    } catch (requestError) {
      if (scopeRef.current !== scope) return;
      setHistoryStatus({ tone: "error", text: conversationManagementError(requestError, "No se pudo restaurar la conversación.") });
    } finally { endConversationOp(id); }
  }

  function archivedViewRows() {
    return archivedView.scope === scopeRef.current ? archivedView.rows : [];
  }

  async function sendMessage(rawMessage = draft, retry = null) {
    const content = rawMessage.trim();
    if (!content || sending || !session) return;
    // The open conversation is being archived or restored: nothing is sent to it.
    if (activeConversationId && ["archive", "restore"].includes(conversationOpsRef.current.get(activeConversationId))) {
      showError("Espera a que termine la operación sobre esta conversación.");
      return;
    }
    // Offline: nothing is sent and the draft stays in the composer.
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      showError(friendlyError("ORB_OFFLINE"), { connectivity: true });
      return;
    }
    // Set synchronously so a background refresh finishing now cannot overwrite
    // the optimistic turn before the next render updates the ref.
    sendingRef.current = true;
    setSending(true); setError("");
    setAnnouncement("Orb está pensando…"); setTurnJustCompleted(false);
    // A retry re-sends the persisted turn; whatever the user is typing stays.
    if (!retry) setDraft("");
    // The text now lives in the turn (and its retry); its draft is removed.
    if (!retry) clearCurrentDraft();
    const clientMessageId = retry?.client_message_id || crypto.randomUUID();
    const optimisticUserId = `local-user-${clientMessageId}`;
    const optimisticAssistantId = `local-assistant-${clientMessageId}`;
    let streamedAssistantId = retry?.assistantId || optimisticAssistantId;
    let conversationId = activeConversationId;
    let streamCompleted = false;
    const recordInterruption = (next) => {
      const failed = next.find((item) => item.id === streamedAssistantId && item.content);
      if (failed) interruptedPartials.current.set(failed.id, failed.content);
      return next;
    };

    if (retry) {
      setMessages((current) => beginAssistantRetry(current, retry.assistantId));
    } else {
      const createdAt = new Date().toISOString();
      setMessages((current) => [...current,
        { id: optimisticUserId, client_message_id: clientMessageId, role: "user", content, created_at: createdAt, displayStatus: "completed" },
        { id: optimisticAssistantId, reply_to_message_id: optimisticUserId, role: "assistant", content: "", created_at: createdAt, displayStatus: "streaming" },
      ]);
    }
    // Anchor the turn on the user's message: follow while the answer is short,
    // then hold once that message reaches the top so the answer reads from its start.
    anchorMessageId.current = retry
      ? messages.find((item) => item.id === retry.assistantId)?.reply_to_message_id || null
      : optimisticUserId;
    commitScrollState(reduceNewTurn(scrollState.current));
    requestAnimationFrame(() => followNow(prefersReducedMotion() ? "auto" : "smooth"));
    restoreComposerFocus();

    try {
      if (!conversationId) {
        const conversation = await createOrbConversation(content);
        conversationId = conversation.id;
        setConversations((current) => [conversation, ...current.filter((item) => item.id !== conversation.id)]);
        skipNextMessageLoad.current = true; setActiveConversationId(conversation.id);
        localStorage.setItem(ACTIVE_CONVERSATION_KEY, conversation.id);
      }
      const controller = new AbortController(); requestController.current = controller;
      await streamOrbMessage({ conversationId, clientMessageId, message: content, surface, signal: controller.signal, onEvent(type, payload) {
        if (type === "start" && payload.assistant_message_id) {
          streamedAssistantId = payload.assistant_message_id;
          setMessages((current) => reconcileAssistantStart(current, optimisticAssistantId, streamedAssistantId));
        }
        if (type === "delta") queueAssistantDelta(streamedAssistantId, payload.delta || "");
        if (type === "completed") {
          flushPendingDeltas();
          setMessages((current) => finishAssistantStream(current, streamedAssistantId));
        }
        if (type === "error") {
          flushPendingDeltas();
          setMessages((current) => recordInterruption(failAssistantStream(current, streamedAssistantId, payload.code)));
        }
      } });
      flushPendingDeltas();
      interruptedPartials.current.delete(streamedAssistantId);
      setAnnouncement("Respuesta de Orb lista.");
      setTurnJustCompleted(true);
      window.clearTimeout(turnCompleteTimer.current);
      turnCompleteTimer.current = window.setTimeout(() => setTurnJustCompleted(false), 1600);
      streamCompleted = true;
    } catch (requestError) {
      if (requestError.name === "AbortError") {
        discardPendingDeltas();
      } else {
        // The failure is shown inline on the assistant message (with its
        // retry/refresh action); the banner is reserved for errors that have no
        // message to attach to, so the same failure is never shown twice.
        flushPendingDeltas();
        setMessages((current) => recordInterruption(failAssistantStream(current, streamedAssistantId, requestError.code)));
        // The inline failure row announces itself; avoid a second announcement.
        setAnnouncement("");
      }
      if (conversationId) {
        listOrbMessages(conversationId).then((rows) => {
          // Other persisted turns still open on the server render as unfinished.
          const normalized = markUnfinishedAssistantMessages(normalizeOrbMessages(rows));
          const terminalAssistant = normalized.find((item) =>
            item.id === streamedAssistantId && ["completed", "failed"].includes(item.displayStatus)
          );
          if (terminalAssistant) setMessages(preserveInterruptedPartials(normalized, interruptedPartials.current));
        }).catch(() => {});
        loadSecondarySnapshot(conversationId, orbLoaders).then((snapshot) => applySecondary(snapshot, true));
      }
    } finally { requestController.current = null; setSending(false); }
    if (streamCompleted) await settleCompletedTurn(conversationId, streamedAssistantId);
  }

  // Runs only after `completed`. Its reads are independent of the reply:
  // a failing history, proposal or conversation-list query can never turn a
  // completed reply into a failed one.
  async function settleCompletedTurn(conversationId, assistantId) {
    const snapshot = await loadConversationSnapshot(conversationId, orbLoaders);
    if (conversationId !== activeConversationRef.current) return;
    if (!snapshot.messagesError) {
      const serverMessages = fromServer(snapshot.messages);
      setMessages((current) => reconcileCompletedAssistant(serverMessages, current, assistantId));
    }
    applySecondary(snapshot, true);
    loadConversations().catch(() => {});
  }

  function retryAssistant(message) {
    const userMessage = messages.find((item) => item.id === message.reply_to_message_id);
    if (!userMessage?.client_message_id) { setError("Este turno no puede reintentarse de forma segura."); return; }
    void sendMessage(userMessage.content, { assistantId: message.id, client_message_id: userMessage.client_message_id });
  }

  useEffect(() => {
    retryHandler.current = retryAssistant;
  });

  const wasSending = useRef(false);
  useEffect(() => {
    if (wasSending.current && !sending) restoreComposerFocus();
    wasSending.current = sending;
  }, [restoreComposerFocus, sending]);

  // Starter prompts and "Pedir cambios" fill the composer so the user can edit
  // before sending; nothing is sent automatically.
  function applyStarterPrompt(text) {
    setDraft(text);
    rememberDraft(text);
    window.requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      textarea.focus();
      textarea.setSelectionRange(text.length, text.length);
    });
  }

  function handleSubmit(event) { event.preventDefault(); void sendMessage(); }
  async function handleConfirmProposal(proposal) {
    setError("");
    setActionVisualState("executing");
    try {
      const result = await confirmOrbActionProposal(proposal.id, proposal.arguments_hash);
      await loadProposals(proposal.conversation_id).catch(() => setNotice(secondaryNotice(["actions"])));
      const projectId = result?.project_id || proposal.display_payload?.project_id;
      if (result?.status === "completed" && projectId && result.task_id) {
        window.dispatchEvent(new CustomEvent("orvesen:project-task-changed", { detail: { projectId, taskId: result.task_id } }));
      }
      // A replayed confirmation returns the existing result: no second success.
      const newlyCompleted = result?.status === "completed" && !result?.replayed;
      const entityId = completedActionEntityId(proposal.action_type, result);
      if (newlyCompleted && entityId) {
        window.dispatchEvent(new CustomEvent("orvesen:orb-action-completed", { detail: { actionType: proposal.action_type, entityId } }));
      }
      setActionVisualState(newlyCompleted ? "complete" : "resting");
      if (newlyCompleted) {
        if (completeTimer.current) window.clearTimeout(completeTimer.current);
        completeTimer.current = window.setTimeout(() => setActionVisualState("resting"), 900);
      }
    }
    catch (requestError) { setActionVisualState("resting"); setError(proposalActionErrorMessage(requestError, "No se pudo confirmar la acción.")); await loadProposals(proposal.conversation_id).catch(() => {}); }
  }
  // "Pedir cambios" never edits the prepared proposal: it starts a revision in
  // the composer so Orb prepares a new one that the backend validates again.
  function handleRequestProposalChanges(proposal) {
    const title = proposal.display_payload?.title;
    applyStarterPrompt(typeof title === "string" && title.trim()
      ? `Quiero ajustar esta propuesta de objetivo («${title.trim()}»): `
      : "Quiero ajustar esta propuesta de objetivo: ");
  }

  async function handleCancelProposal(proposal) {
    setError("");
    try { await cancelOrbActionProposal(proposal.id); await loadProposals(proposal.conversation_id).catch(() => setNotice(secondaryNotice(["actions"]))); }
    catch (requestError) { setError(proposalActionErrorMessage(requestError, "No se pudo descartar la propuesta.")); await loadProposals(proposal.conversation_id).catch(() => {}); }
  }
  // Enter sends (never during IME composition); Shift+Enter is a newline.
  function handleKeyDown(event) {
    if (!shouldSubmitOnEnter(event)) return;
    event.preventDefault();
    void sendMessage();
  }

  // Memoized rows only re-render when their own message or proposals change:
  // lookups are grouped once per proposal update and handlers keep one identity.
  useEffect(() => {
    actionHandlers.current = {
      confirmProposal: handleConfirmProposal,
      requestProposalChanges: handleRequestProposalChanges,
      cancelProposal: handleCancelProposal,
    };
  });
  const onConfirmProposal = useCallback((proposal) => actionHandlers.current?.confirmProposal(proposal), []);
  const onCancelProposal = useCallback((proposal) => actionHandlers.current?.cancelProposal(proposal), []);
  const onRequestProposalChanges = useCallback((proposal) => actionHandlers.current?.requestProposalChanges(proposal), []);
  const actionProposalGroups = useMemo(() => groupByUserMessage(proposals), [proposals]);
  const showPresence = hasConversation && mode !== "panel";
  const presence = derivePresence({
    sending,
    actionVisualState,
    lastAssistantStatus: lastAssistantStatus(messages),
    turnJustCompleted,
    pendingApprovals: countPendingApprovals({ proposals }),
  });
  const visibleActive = useMemo(() => filterConversationsByTitle(conversations, historySearch), [conversations, historySearch]);
  const historyGroups = useMemo(() => groupConversationsByRecency(visibleActive), [visibleActive]);
  // The archived list is shown only for the user and organization that loaded it.
  const archived = archivedView.scope === managementScope ? archivedView : { status: "idle", rows: [] };
  const visibleArchived = filterConversationsByTitle(archived.rows, historySearch);
  const historyResults = historyResultsAnnouncement({ filter: historyFilter, query: historySearch, count: historyFilter === "archived" ? visibleArchived.length : visibleActive.length });
  // An offer made under another user or organization is never shown.
  const visibleArchiveUndo = archiveUndo && archiveUndo.scope === managementScope ? archiveUndo : null;
  const discoveryTarget = mode === "page" ? orbDiscoveryTarget({
    organizationId, userId, conversationId: activeConversationId, discoveryAllowed: canAccess("discovery"),
  }) : null;
  const discoveryLink = discoveryTarget ? <Link className="ml-2 whitespace-nowrap rounded-md px-2 py-2 text-xs font-semibold underline underline-offset-4" to={discoveryTarget.to} state={discoveryTarget.state}>Abrir Discovery</Link> : null;

  return <div className={`orb-page ${mode === "panel" ? "orb-page-panel" : ""}`}>
    {historyOpen && <button type="button" className="orb-history-backdrop" aria-label="Cerrar conversaciones" tabIndex={-1} onClick={closeHistory} />}
    <aside ref={historyRef} className={`orb-history ${historyOpen ? "is-open" : ""}`} inert={compactLayout && !historyOpen} onKeyDown={handleHistoryKeyDown} aria-label="Conversaciones">
      <div className="orb-history-header"><div><p className="orb-eyebrow">ORVESEN IA</p><h2>Conversaciones</h2></div><button type="button" className="orb-mobile-close" onClick={closeHistory} aria-label="Cerrar conversaciones"><X size={19} /></button></div>
      <button ref={newChatRef} className="orb-new-chat" onClick={startNewConversation} disabled={sending}><Plus size={18} /> Nueva conversación{draftKeys.has(NEW_CONVERSATION_DRAFT) && activeConversationId ? <em className="orb-draft-badge">Borrador</em> : null}</button>
      {historyStatus ? <p className={`orb-history-status is-${historyStatus.tone}`} role={historyStatus.tone === "error" ? "alert" : "status"}>{historyStatus.text}</p> : null}
      <div className="orb-history-tools">
        <div className="orb-history-filters" role="group" aria-label="Mostrar conversaciones">
          <button type="button" aria-pressed={historyFilter === "active"} onClick={() => selectHistoryFilter("active")}><MessageSquareText size={15} aria-hidden="true" /> Activas</button>
          <button type="button" aria-pressed={historyFilter === "archived"} onClick={() => selectHistoryFilter("archived")}><Archive size={15} aria-hidden="true" /> Archivadas</button>
        </div>
        <div className="orb-history-search">
          <Search size={16} aria-hidden="true" />
          <input ref={historySearchRef} type="search" value={historySearch} onChange={(event) => setHistorySearch(event.target.value)} onKeyDown={handleHistorySearchKeyDown} placeholder="Buscar por título" aria-label={historyFilter === "archived" ? "Buscar conversaciones archivadas por título" : "Buscar conversaciones por título"} enterKeyHint="search" autoComplete="off" spellCheck="false" />
          {historySearch ? <button type="button" className="orb-history-search-clear" onClick={clearHistorySearch} aria-label="Borrar búsqueda"><X size={15} aria-hidden="true" /></button> : null}
        </div>
        <p className="orb-sr-only" role="status">{historyResults}</p>
      </div>
      <div className="orb-conversation-list">
        {historyFilter === "active" ? <>
        {loading ? <div className="orb-history-loading"><LoaderCircle className="orb-spin" size={18} /> Cargando</div> : null}
        {!loading && visibleActive.length === 0 ? <p className="orb-history-empty">{emptyHistoryMessage({ filter: "active", query: historySearch })}</p> : null}
        {historyGroups.map((group) => <div key={group.key} className="orb-history-group" role="group" aria-labelledby={`${historyGroupId}-${group.key}`}>
          <p id={`${historyGroupId}-${group.key}`} className="orb-history-group-label">{group.label}</p>
          {group.items.map((conversation) => {
            const op = conversationOps[conversation.id];
            const title = conversation.title || "Nueva conversación";
            const menuId = `${historyGroupId}-actions-${conversation.id}`;
            const menuOpen = conversationMenuId === conversation.id;
            if (renaming?.id === conversation.id) {
              return <form key={conversation.id} className="orb-conversation-rename" onSubmit={submitRename} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancelRename(conversation.id); } }}>
                <input ref={renameInputRef} value={renaming.draft} onChange={(event) => setRenaming((current) => current && { ...current, draft: event.target.value, error: "" })} aria-label="Nuevo título de la conversación" aria-invalid={renaming.error ? "true" : undefined} aria-describedby={renaming.error ? `${menuId}-error` : undefined} readOnly={op === "rename"} enterKeyHint="done" autoComplete="off" spellCheck="false" />
                <div className="orb-conversation-rename-actions">
                  <button type="submit" disabled={op === "rename"}>{op === "rename" ? <LoaderCircle className="orb-spin" size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />} Guardar</button>
                  <button type="button" onClick={() => cancelRename(conversation.id)} disabled={op === "rename"}>Cancelar</button>
                </div>
                {renaming.error ? <p id={`${menuId}-error`} className="orb-conversation-rename-error" role="alert">{renaming.error}</p> : null}
              </form>;
            }
            return <div key={conversation.id} className={`orb-conversation-row${op ? " is-busy" : ""}`}>
              <div className="orb-conversation-line">
                <button type="button" className={`orb-conversation-item ${conversation.id === activeConversationId ? "is-active" : ""}`} aria-current={conversation.id === activeConversationId ? "true" : undefined} onClick={() => selectConversation(conversation.id)} disabled={sending || op === "archive" || op === "restore"}><MessageSquareText size={16} aria-hidden="true" /><span>{title}</span>{draftKeys.has(conversation.id) && conversation.id !== activeConversationId ? <em className="orb-draft-badge">Borrador</em> : null}</button>
                <button type="button" id={`${historyGroupId}-options-${conversation.id}`} className="orb-conversation-more" aria-label={`Opciones de «${title}»`} aria-expanded={menuOpen} aria-controls={menuOpen ? menuId : undefined} onClick={() => toggleConversationMenu(conversation.id)} onKeyDown={(event) => menuOpen && handleConversationMenuKeyDown(event, conversation.id)} disabled={sending || Boolean(op)}>{op ? <LoaderCircle className="orb-spin" size={16} aria-hidden="true" /> : <Ellipsis size={18} aria-hidden="true" />}</button>
              </div>
              {menuOpen ? <div id={menuId} className="orb-conversation-actions" onKeyDown={(event) => handleConversationMenuKeyDown(event, conversation.id)}>
                <button type="button" onClick={() => startRename(conversation)}><Pencil size={15} aria-hidden="true" /> Renombrar</button>
                <button type="button" onClick={() => void archiveConversation(conversation)}><Archive size={15} aria-hidden="true" /> Archivar</button>
              </div> : null}
            </div>;
          })}
        </div>)}
        </> : <div className="orb-archived-list" role="group" aria-label="Conversaciones archivadas">
          {archived.status === "loading" && !archived.rows.length ? <div className="orb-history-loading"><LoaderCircle className="orb-spin" size={18} /> Cargando archivadas</div> : null}
          {archived.status === "error" ? <div className="orb-history-error" role="alert"><span>{archived.error}</span><button type="button" onClick={() => void loadArchivedConversations()}><RefreshCw size={14} aria-hidden="true" /> Reintentar</button></div> : null}
          {archived.status === "ready" && visibleArchived.length === 0 ? <p className="orb-history-empty">{emptyHistoryMessage({ filter: "archived", query: historySearch })}</p> : null}
          {visibleArchived.map((conversation) => {
            const op = conversationOps[conversation.id];
            const title = conversation.title || "Nueva conversación";
            return <div key={conversation.id} className={`orb-archived-row${op ? " is-busy" : ""}`}>
              <span className="orb-archived-title"><Archive size={15} aria-hidden="true" /><span>{title}</span></span>
              <button type="button" id={`${historyGroupId}-restore-${conversation.id}`} className="orb-archived-restore" aria-label={`Restaurar «${title}»`} onClick={() => void restoreArchivedConversation(conversation)} disabled={sending || Boolean(op)}>{op ? <LoaderCircle className="orb-spin" size={15} aria-hidden="true" /> : <ArchiveRestore size={15} aria-hidden="true" />} Restaurar</button>
            </div>;
          })}
        </div>}
      </div>
    </aside>

    <section className={`orb-chat ${hasConversation ? "has-conversation" : "is-empty"}${showPresence ? " has-presence" : ""}`}>
      {/* In the flow above the messages (not floating over them) below 1024px;
          it also carries Orb's presence once a conversation is open. */}
      <div className="orb-chat-toolbar"><button className="orb-history-toggle" ref={historyToggleRef} type="button" onClick={openHistory} aria-label="Abrir conversaciones" aria-expanded={compactLayout ? historyOpen : undefined}><Menu size={19} /><span>Conversaciones</span></button>{showPresence ? <OrbPresence state={presence} /> : null}</div>
      {hasConversation && discoveryLink ? <div className="flex shrink-0 justify-end px-3 sm:px-6">{discoveryLink}</div> : null}
      <p className="orb-sr-only" aria-live="polite">{announcement}</p>
      {!hasConversation ? <div className="orb-welcome">
        <OrbSphere size={88} state={sending ? "thinking" : actionVisualState} className="orb-welcome-sphere" />
        <p className="orb-eyebrow">{isBusiness ? businessName || "Mi negocio" : "ORVESEN IA"}</p>
        <h1>Orb</h1>
        <h2>{isBarber ? "¿Qué necesita tu barbería hoy?" : isBusiness ? "¿Qué quieres mejorar en tu negocio?" : "¿En qué trabajamos hoy?"}</h2>
        <p className="orb-welcome-copy">{isBarber ? "Podemos revisar tus citas, preparar el día o encontrar un próximo paso para que tus clientes vuelvan." : isBusiness ? "Cuéntame tu objetivo y revisamos juntos la información disponible de tu negocio." : "Tu inteligencia para pensar, decidir y operar mejor."}</p>
        <div className="orb-suggestions">{starterPrompts.map((prompt) => <button key={prompt.text} type="button" onClick={() => applyStarterPrompt(prompt.text)}>{prompt.text}</button>)}{discoveryLink}</div>
      </div> : <div className="orb-message-scroll" ref={scrollRef} onScroll={handleScroll} onWheel={markUserScrollIntent} onTouchStart={markUserScrollIntent} onTouchMove={markUserScrollIntent} onTouchEnd={markUserScrollIntent} onTouchCancel={markUserScrollIntent} onPointerDown={markUserScrollIntent} onKeyDown={markUserScrollIntent}><div className="orb-message-column" role="log" aria-live="off" aria-label="Conversación con Orb">
        {loadingMessages ? <div className="orb-centered-state"><LoaderCircle className="orb-spin" size={22} /> Cargando conversación</div> : null}
        {!loadingMessages && messages.map((message) => <OrbMessage key={message.id} message={message} sending={sending} onRetry={handleRetry} onRefresh={handleRefresh} proposals={proposalsForMessage(actionProposalGroups, message)} onConfirmProposal={onConfirmProposal} onCancelProposal={onCancelProposal} onRequestProposalChanges={onRequestProposalChanges} />)}
      </div></div>}

      <div className="orb-composer-shell">
        {latestControl.showLatest ? <button type="button" className={`orb-jump-latest${latestControl.unread ? " has-unread" : ""}`} onClick={() => scrollToLatest()} aria-label={latestControl.unread ? "Ir al último mensaje, hay contenido nuevo" : "Ir al último mensaje"}><ArrowDown size={16} aria-hidden="true" />{latestControl.unread ? <span className="orb-jump-latest-dot" aria-hidden="true" /> : null}</button> : null}
        {error ? <div className="orb-error" role="alert"><AlertCircle size={16} aria-hidden="true" /><span>{error}</span>{errorAction ? <button type="button" className="orb-error-action" onClick={errorAction.run} disabled={sending}>{errorAction.label}</button> : null}<button type="button" className="orb-error-dismiss" onClick={() => setError("")} aria-label="Cerrar aviso"><X size={15} /></button></div> : null}
        {!error && notice ? <div className="orb-notice" role="status"><Info size={16} /><span>{notice}</span></div> : null}
        {/* The textarea stays enabled while sending (read-only) so it keeps focus
            and the Android keyboard stays open; the send button never takes focus. */}
        <form ref={composerRef} className="orb-composer" onSubmit={handleSubmit}><textarea ref={textareaRef} value={draft} onChange={(event) => updateDraft(event.target.value)} onKeyDown={handleKeyDown} placeholder="Escribe tu mensaje…" rows={1} maxLength={8000} readOnly={sending} aria-busy={sending} enterKeyHint="send" aria-label="Mensaje para Orb" /><button type="submit" disabled={sending || !draft.trim()} onMouseDown={(event) => event.preventDefault()} aria-label="Enviar mensaje">{sending ? <LoaderCircle className="orb-spin" size={19} /> : <Send size={19} />}</button></form>
        <p className="orb-disclaimer"><Sparkles size={12} /> Orb puede equivocarse. Verifica las decisiones importantes.</p>
      </div>
    </section>
    {visibleArchiveUndo ? <div className="orb-undo-toast" role="status">
      <span>Conversación archivada</span>
      <button type="button" onClick={() => void undoArchive()} disabled={conversationOps[visibleArchiveUndo.id] === "restore"}>{conversationOps[visibleArchiveUndo.id] === "restore" ? <LoaderCircle className="orb-spin" size={15} aria-hidden="true" /> : <Undo2 size={15} aria-hidden="true" />} Deshacer</button>
    </div> : null}
  </div>;
}

export default function Orb() {
  return <OrbExperience />;
}
