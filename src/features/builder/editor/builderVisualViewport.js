const ATTRIBUTE = "data-builder-visual-viewport";
const VARIABLES = ["--builder-vv-left", "--builder-vv-top", "--builder-vv-width", "--builder-vv-height"];
const SCROLL_AREA = ".landing-floating-panel-content,.orvesen-mobile-add-scroll";
const MARGIN = 12;
const TOLERANCE = 1;

/** Local to one mounted/open panel. CSS adds the 12px margin to these RAW VV bounds. */
export function registerBuilderVisualViewport(panel, { view = panel?.ownerDocument?.defaultView, onResize } = {}) {
  const document = panel?.ownerDocument;
  const viewport = view?.visualViewport;
  if (!panel?.style || !panel.addEventListener || !document?.documentElement ||
      !view?.addEventListener) return { sync: () => false, dispose() {} };

  const previousAttribute = panel.getAttribute(ATTRIBUTE);
  const previousStyles = VARIABLES.map((name) => ({ name, value: panel.style.getPropertyValue(name), priority: panel.style.getPropertyPriority(name) }));
  let applied = null;
  let frame = null;
  let disposed = false;

  function visible(node) {
    if (!node?.isConnected || !node.getClientRects?.().length || node.closest?.('[hidden],[aria-hidden="true"],[inert]')) return false;
    const style = view.getComputedStyle?.(node);
    return style?.display !== "none" && style?.visibility !== "hidden" && style?.visibility !== "collapse";
  }

  function reducedViewport() {
    if (!viewport) return null;
    const width = viewport.width, height = viewport.height;
    const left = viewport.offsetLeft ?? 0, top = viewport.offsetTop ?? 0;
    const layoutWidth = document.documentElement.clientWidth, layoutHeight = document.documentElement.clientHeight;
    if (![width, height, left, top, layoutWidth, layoutHeight].every(Number.isFinite) ||
        width <= 0 || height <= 0 || layoutWidth <= 0 || layoutHeight <= 0) return null;
    if (layoutWidth - width <= TOLERANCE && layoutHeight - height <= TOLERANCE &&
        Math.abs(left) <= TOLERANCE && Math.abs(top) <= TOLERANCE) return null;
    // Do not clamp panned/zoomed VV coordinates to an assumed layout rectangle.
    return { left, top, width, height };
  }

  function restore() {
    if (!applied) return;
    for (let index = 0; index < previousStyles.length; index += 1) {
      const old = previousStyles[index];
      if (panel.style.getPropertyValue(old.name) !== applied[index] || panel.style.getPropertyPriority(old.name)) continue;
      if (old.value) panel.style.setProperty(old.name, old.value, old.priority);
      else panel.style.removeProperty(old.name);
    }
    if (panel.getAttribute(ATTRIBUTE) === "true") {
      if (previousAttribute === null) panel.removeAttribute(ATTRIBUTE);
      else panel.setAttribute(ATTRIBUTE, previousAttribute);
    }
    applied = null;
  }

  function scrollFocusedControl(rect) {
    if (!visible(panel) || document.hasFocus?.() === false) return;
    const control = document.activeElement;
    if (!control || control === panel || !panel.contains(control) || !visible(control)) return;
    try { if (document.querySelector?.("dialog:modal")) return; } catch { /* Older engines may not support :modal. */ }
    const modal = control.closest?.('[aria-modal="true"]');
    if (modal && modal !== panel) return;
    const area = control.closest?.(SCROLL_AREA);
    if (!area || !panel.contains(area) || !visible(area)) return;
    const bounds = area.getBoundingClientRect(), field = control.getBoundingClientRect();
    const left = Math.max(bounds.left, rect.left) + MARGIN, right = Math.min(bounds.right, rect.left + rect.width) - MARGIN;
    const top = Math.max(bounds.top, rect.top) + MARGIN, bottom = Math.min(bounds.bottom, rect.top + rect.height) - MARGIN;
    if (right <= left || bottom <= top) return;
    const delta = (start, end, minimum, maximum) => end - start > maximum - minimum ? start - minimum :
      start < minimum ? start - minimum : end > maximum ? end - maximum : 0;
    const dx = delta(field.left, field.right, left, right), dy = delta(field.top, field.bottom, top, bottom);
    // The browser clamps these local offsets. Never focus(), scrollIntoView(), or scroll the document.
    if (dx) area.scrollLeft += dx;
    if (dy) area.scrollTop += dy;
  }

  function sync() {
    if (disposed) return false;
    if (!visible(panel)) { restore(); return false; }
    const rect = reducedViewport();
    if (rect) {
      applied = [rect.left, rect.top, rect.width, rect.height].map((value) => `${value}px`);
      VARIABLES.forEach((name, index) => panel.style.setProperty(name, applied[index]));
      panel.setAttribute(ATTRIBUTE, "true");
    } else restore();
    // Let the host's existing containPanel read CSS after the variables are applied/restored.
    try { onResize?.({ active: Boolean(rect), rect }); } catch { /* Consumer errors must not prevent local cleanup. */ }
    if (!disposed && rect) {
      const current = reducedViewport();
      if (current) scrollFocusedControl(current);
    }
    return Boolean(rect);
  }

  function schedule() {
    if (disposed || frame !== null) return;
    if (typeof view.requestAnimationFrame !== "function") { sync(); return; }
    frame = view.requestAnimationFrame(() => { frame = null; if (!disposed) sync(); });
  }

  viewport?.addEventListener?.("resize", schedule);
  viewport?.addEventListener?.("scroll", schedule);
  view.addEventListener("resize", schedule);
  panel.addEventListener("focusin", schedule);
  sync();
  return {
    sync,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (frame !== null) view.cancelAnimationFrame?.(frame);
      frame = null;
      viewport?.removeEventListener?.("resize", schedule);
      viewport?.removeEventListener?.("scroll", schedule);
      view.removeEventListener("resize", schedule);
      panel.removeEventListener("focusin", schedule);
      restore();
    },
  };
}
