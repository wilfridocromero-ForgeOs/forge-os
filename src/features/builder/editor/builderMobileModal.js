const MOBILE_QUERY = "(max-width: 900px)";
const FOCUSABLE = "button,input,select,textarea,a[href],area[href],summary,[tabindex],[contenteditable='true']";

/**
 * Local ownership of the mobile Builder sheet, not an application overlay manager.
 * isActive() stays true while a visible sheet yields to another semantic modal;
 * the Editor must suppress its own shortcuts for that entire interval.
 *
 * A superior owns its focus/background policy. We release only our inert locks
 * while yielding, so an unknown portal wrapper or backdrop cannot be disabled.
 * Unannotated div overlays cannot be classified reliably without cooperation.
 */
export function registerBuilderMobileModal({ layer, panel, onClose, returnFocus, fallbackFocus, onActiveChange, view = panel?.ownerDocument?.defaultView } = {}) {
  const document = panel?.ownerDocument;
  if (!layer || !panel || !document?.body || !view?.addEventListener || typeof onClose !== "function") {
    return { isActive: () => false, dispose() {} };
  }
  const media = view.matchMedia?.(MOBILE_QUERY);
  const opener = returnFocus || document.activeElement;
  const ownedInert = new Map();
  const originalTabIndex = panel.getAttribute("tabindex");
  let addedTabIndex = false;
  let active = false;
  let suspended = false;
  let disposed = false;
  let reconciling = false;
  let redirecting = false;
  let closeRequested = false;
  let lastInside = null;

  function rendered(node) {
    if (!node?.isConnected || node.hidden || node.getAttribute?.("aria-hidden") === "true") return false;
    if (!node.getClientRects?.().length) return false;
    const style = view.getComputedStyle?.(node);
    return style?.display !== "none" && style?.visibility !== "hidden" && style?.visibility !== "collapse";
  }

  function hasDocumentFocus() {
    return document.hasFocus?.() !== false;
  }

  function inertAncestor(node) {
    return node?.closest?.("[inert]") || null;
  }

  function canFocus(node) {
    return rendered(node) && !inertAncestor(node) && !node.matches?.(":disabled") && typeof node.focus === "function";
  }

  function superiorModal() {
    // Do not filter out inert ancestors: one of those locks may be ours, and
    // must be released before a newly inserted superior can receive focus.
    for (const node of document.querySelectorAll("dialog,[role='dialog'],[role='alertdialog']")) {
      if (node === panel) continue;
      let nativeModal = false;
      try { nativeModal = node.matches(":modal"); } catch { /* Older engines may lack :modal. */ }
      // The browser's top layer has priority independently of ARIA hiding.
      if (nativeModal) return node;
      if (rendered(node) && node.getAttribute("aria-modal") === "true" &&
        !node.closest('[aria-hidden="true"],[hidden]')) return node;
    }
    return null;
  }

  function releaseInert(node) {
    const acquiredValue = ownedInert.get(node);
    // Preserve a changed attribute value written by another owner. Identical
    // concurrent boolean locks need an application-wide protocol, outside here.
    if (node.getAttribute("inert") === acquiredValue) node.removeAttribute("inert");
    ownedInert.delete(node);
  }

  function backgroundBranches() {
    const nodes = new Set();
    function walk(parent) {
      for (const child of parent.children) {
        if (child === layer) continue;
        if (child.contains(layer)) walk(child);
        else nodes.add(child);
      }
    }
    walk(document.body);
    return nodes;
  }

  function reconcileInert() {
    const desired = active && !suspended ? backgroundBranches() : new Set();
    for (const node of ownedInert.keys()) if (!desired.has(node)) releaseInert(node);
    for (const node of desired) {
      if (ownedInert.has(node)) {
        if (!node.hasAttribute("inert")) node.setAttribute("inert", "");
      } else if (!node.hasAttribute("inert") && !node.inert) {
        node.setAttribute("inert", "");
        ownedInert.set(node, node.getAttribute("inert"));
      }
    }
  }

  function tabbables() {
    return [...panel.querySelectorAll(FOCUSABLE)].filter((node) => canFocus(node) && node.tabIndex >= 0);
  }

  function focus(node) {
    if (!hasDocumentFocus() || !canFocus(node)) return false;
    try { node.focus({ preventScroll: true }); } catch { return false; }
    return document.activeElement === node || node.contains(document.activeElement);
  }

  function focusInside(last = false) {
    if (redirecting || !active || suspended || !hasDocumentFocus() || superiorModal()) return;
    redirecting = true;
    try {
      const controls = tabbables();
      const preferred = last ? controls.at(-1) : lastInside && panel.contains(lastInside) && canFocus(lastInside) ? lastInside :
        panel.querySelector(".orvesen-mobile-add-close") || controls[0];
      if (preferred && focus(preferred)) lastInside = preferred;
      else {
        if (!panel.hasAttribute("tabindex")) { panel.setAttribute("tabindex", "-1"); addedTabIndex = true; }
        focus(panel);
      }
    } finally { redirecting = false; }
  }

  function restore() {
    if (!hasDocumentFocus() || superiorModal()) return;
    const current = document.activeElement;
    // Never steal a meaningful focus that a different interaction has acquired.
    if (current && current !== document.body && !layer.contains(current) && canFocus(current)) return;
    if (focus(opener)) return;
    try {
      const fallback = typeof fallbackFocus === "function" ? fallbackFocus() : fallbackFocus;
      focus(fallback);
    } catch { /* A missing route fallback must not break cleanup. */ }
  }

  function publish() {
    try { onActiveChange?.(active); } catch { /* Consumer errors must not retain inert locks. */ }
  }

  function sync() {
    if (disposed || reconciling) return active;
    reconciling = true;
    const previous = active;
    const wasSuspended = suspended;
    try {
      const mobile = media ? media.matches : Number.isFinite(view.innerWidth) && view.innerWidth <= 900;
      active = Boolean(mobile && document.body.contains(layer) && rendered(layer) && rendered(panel));
      suspended = active && Boolean(superiorModal());
      reconcileInert();
      if (previous !== active) publish();
    } finally { reconciling = false; }
    if (active && (!previous || wasSuspended && !suspended)) focusInside();
    if (previous && !active) restore();
    return active;
  }

  function keyDown(event) {
    if (!sync() || suspended || superiorModal() || !hasDocumentFocus() || event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!closeRequested) { closeRequested = true; onClose(); }
      return;
    }
    if (event.key !== "Tab") return;
    const controls = tabbables();
    const current = document.activeElement;
    const outside = !panel.contains(current);
    if (!controls.length || outside || current === panel || event.shiftKey && current === controls[0] || !event.shiftKey && current === controls.at(-1)) {
      event.preventDefault();
      if (event.shiftKey) focusInside(true);
      else {
        lastInside = controls[0] || null;
        focusInside();
      }
    }
  }

  function focusIn(event) {
    if (redirecting || !sync() || suspended || superiorModal()) return;
    if (panel.contains(event.target)) lastInside = event.target;
    else focusInside();
  }

  const observer = view.MutationObserver ? new view.MutationObserver(() => { if (!disposed) sync(); }) : null;
  // No blur handling, timers or deferred autofocus: native confirm/prompt and a
  // later unmount cannot be chased by a stale callback. Events recheck priority
  // synchronously, independently of the observer's microtask delivery.
  observer?.observe(document.body, { subtree: true, childList: true, attributes: true,
    attributeFilter: ["class", "style", "hidden", "aria-hidden", "aria-modal", "role", "open"] });
  view.addEventListener("keydown", keyDown, true);
  document.addEventListener("focusin", focusIn, true);
  view.addEventListener("resize", sync);
  if (media?.addEventListener) media.addEventListener("change", sync);
  else media?.addListener?.(sync);
  sync();

  return {
    isActive() { return sync(); },
    dispose({ restoreFocus: restoreFocusOnClose = true } = {}) {
      if (disposed) return;
      disposed = true;
      observer?.disconnect();
      view.removeEventListener("keydown", keyDown, true);
      document.removeEventListener("focusin", focusIn, true);
      view.removeEventListener("resize", sync);
      if (media?.removeEventListener) media.removeEventListener("change", sync);
      else media?.removeListener?.(sync);
      const wasActive = active;
      active = false;
      suspended = false;
      for (const node of ownedInert.keys()) releaseInert(node);
      if (addedTabIndex && originalTabIndex === null && panel.getAttribute("tabindex") === "-1") panel.removeAttribute("tabindex");
      if (wasActive) publish();
      if (wasActive && restoreFocusOnClose) restore();
    },
  };
}
