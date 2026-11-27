import assert from "node:assert/strict";
import test from "node:test";
import { registerBuilderMobileModal } from "./builderMobileModal.js";

// This fake models event multiplicity, inert inheritance and synchronous focusin.
// It deliberately does not claim native Tab, CSS layout, confirm or top-layer coverage.
class Target {
  listeners = new Map();
  addEventListener(type, listener, capture = false) {
    const rows = this.listeners.get(type) || [];
    if (!rows.some((row) => row.listener === listener && row.capture === capture)) rows.push({ listener, capture });
    this.listeners.set(type, rows);
  }
  removeEventListener(type, listener, capture = false) {
    this.listeners.set(type, (this.listeners.get(type) || []).filter((row) => row.listener !== listener || row.capture !== capture));
  }
  emit(type, props = {}) {
    const event = { type, target: props.target || this, defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; },
      stopImmediatePropagation() { this.stopped = true; this.immediate = true; }, ...props };
    const rows = [...(this.listeners.get(type) || [])];
    for (const { listener } of [...rows.filter((row) => row.capture), ...rows.filter((row) => !row.capture)]) { listener(event); if (event.immediate) break; }
    return event;
  }
  count(type) { return (this.listeners.get(type) || []).length; }
}

class Node {
  constructor(document, tag = "div", attrs = {}) {
    this.ownerDocument = document; this.tagName = tag.toUpperCase(); this.children = []; this.parentNode = null;
    this.attrs = new Map(Object.entries(attrs)); this.disabled = false; this.hidden = false; this.display = "block"; this.visibility = "visible";
  }
  get isConnected() { return this === this.ownerDocument.body || Boolean(this.parentNode?.isConnected); }
  get inert() { return this.hasAttribute("inert"); }
  get tabIndex() { return this.hasAttribute("tabindex") ? Number(this.getAttribute("tabindex")) : ["BUTTON", "INPUT", "SELECT", "TEXTAREA", "SUMMARY"].includes(this.tagName) || this.tagName === "A" && this.hasAttribute("href") ? 0 : -1; }
  getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; }
  setAttribute(name, value) { this.attrs.set(name, String(value)); }
  hasAttribute(name) { return this.attrs.has(name); }
  removeAttribute(name) { this.attrs.delete(name); }
  append(node) { node.parentNode?.remove(node); this.children.push(node); node.parentNode = this; return node; }
  remove(node) { this.children = this.children.filter((child) => child !== node); node.parentNode = null; }
  contains(node) { return node === this || this.children.some((child) => child.contains(node)); }
  closest(selector) {
    const matches = selector === "[inert]" ? this.inert : selector === '[aria-hidden="true"],[hidden]' ?
      this.getAttribute("aria-hidden") === "true" || this.hidden || this.hasAttribute("hidden") : false;
    return matches ? this : this.parentNode?.closest(selector) || null;
  }
  matches(selector) { return selector === ":disabled" ? this.disabled : selector === ":modal" ? this.nativeModal === true : false; }
  getClientRects() {
    let node = this;
    while (node) { if (node.hidden || node.display === "none") return []; node = node.parentNode; }
    return this.isConnected ? [{}] : [];
  }
  descendants() { return this.children.flatMap((child) => [child, ...child.descendants()]); }
  querySelectorAll(selector) {
    if (selector === "dialog,[role='dialog'],[role='alertdialog']") return this.descendants().filter((node) => node.tagName === "DIALOG" || ["dialog", "alertdialog"].includes(node.getAttribute("role")));
    return this.descendants().filter((node) => ["BUTTON", "INPUT", "SELECT", "TEXTAREA", "SUMMARY"].includes(node.tagName) || node.hasAttribute("tabindex") || node.tagName === "A" && node.hasAttribute("href") || node.getAttribute("contenteditable") === "true");
  }
  querySelector(selector) { return selector === ".orvesen-mobile-add-close" ? this.descendants().find((node) => node.getAttribute("class")?.split(" ").includes("orvesen-mobile-add-close")) || null : null; }
  focus() {
    if (!this.isConnected || this.disabled || this.closest("[inert]") || !this.getClientRects().length || this.visibility === "hidden") return;
    this.ownerDocument.activeElement = this;
    this.ownerDocument.emit("focusin", { target: this });
  }
}

function fixture({ width = 390, nested = false } = {}) {
  const document = new Target();
  document.body = new Node(document, "body"); document.activeElement = document.body; document.focused = true;
  document.hasFocus = () => document.focused;
  document.querySelectorAll = (selector) => document.body.querySelectorAll(selector);
  const view = new Target(); document.defaultView = view; view.innerWidth = width;
  view.getComputedStyle = (node) => ({ display: node.display, visibility: node.visibility });
  const media = new Target(); media.matches = width <= 900; view.matchMedia = () => media;
  const observers = [];
  view.MutationObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe() { this.connected = true; }
    disconnect() { this.connected = false; }
  };
  const app = document.body.append(new Node(document));
  const opener = app.append(new Node(document, "button"));
  const fallback = app.append(new Node(document, "div", { tabindex: "-1" }));
  const background = app.append(new Node(document, "button"));
  const layer = (nested ? app : document.body).append(new Node(document));
  const backdrop = layer.append(new Node(document, "button"));
  const panel = layer.append(new Node(document, "section", { role: "dialog", "aria-modal": "true" }));
  const first = panel.append(new Node(document, "button"));
  const close = panel.append(new Node(document, "button", { class: "orvesen-mobile-add-close" }));
  const input = panel.append(new Node(document, "input"));
  let closes = 0; const changes = [];
  document.activeElement = opener;
  const options = { layer, panel, returnFocus: opener, fallbackFocus: fallback, onClose: () => closes++, onActiveChange: (value) => changes.push(value), view };
  return { document, view, media, app, opener, fallback, background, layer, backdrop, panel, first, close, input, options, changes,
    get closes() { return closes; }, start(extra = {}) { return registerBuilderMobileModal({ ...options, ...extra }); },
    mutate() { for (const observer of observers) if (observer.connected) observer.callback([]); },
    lateMutations() { for (const observer of observers) observer.callback([]); },
    resize(next) { view.innerWidth = next; media.matches = next <= 900; media.emit("change"); view.emit("resize"); },
    key(key, extra = {}) { return view.emit("keydown", { key, target: document.activeElement, ...extra }); },
  };
}

test("visible mobile sheet owns focus, background and one active notification", () => {
  const f = fixture(); const modal = f.start();
  assert.equal(modal.isActive(), true); assert.equal(f.document.activeElement, f.close);
  assert.equal(f.app.inert, true); assert.equal(f.layer.inert, false); assert.deepEqual(f.changes, [true]);
  f.mutate(); f.view.emit("resize"); assert.deepEqual(f.changes, [true]); modal.dispose();
});

test("desktop or CSS-hidden sheet cannot lock or focus the application", () => {
  for (const kind of ["desktop", "layer", "panel"]) {
    const f = fixture({ width: kind === "desktop" ? 1200 : 390 });
    if (kind === "layer") f.layer.display = "none";
    if (kind === "panel") f.panel.hidden = true;
    const modal = f.start(); assert.equal(modal.isActive(), false); assert.equal(f.app.inert, false);
    assert.equal(f.document.activeElement, f.opener); assert.deepEqual(f.changes, []); modal.dispose();
  }
});

test("nested portal inerts sibling branches without inerting an ancestor of itself", () => {
  const f = fixture({ nested: true }); const modal = f.start();
  assert.equal(f.app.inert, false); assert.equal(f.background.inert, true); assert.equal(f.opener.inert, true);
  assert.equal(f.layer.inert, false); modal.dispose(); assert.equal(f.background.inert, false);
});

test("preexisting inert attributes are not rewritten or removed", () => {
  const f = fixture(); f.app.setAttribute("inert", "existing-owner"); const modal = f.start();
  assert.equal(f.app.getAttribute("inert"), "existing-owner"); modal.dispose();
  assert.equal(f.app.getAttribute("inert"), "existing-owner");
});

test("a changed inert value acquired by another owner survives cleanup", () => {
  const f = fixture(); const modal = f.start(); f.app.setAttribute("inert", "other-owner"); modal.dispose();
  assert.equal(f.app.getAttribute("inert"), "other-owner");
});

test("Tab wraps only at the first/last boundaries", () => {
  const f = fixture(); const modal = f.start();
  f.input.focus(); assert.equal(f.key("Tab").defaultPrevented, true); assert.equal(f.document.activeElement, f.first);
  assert.equal(f.key("Tab", { shiftKey: true }).defaultPrevented, true); assert.equal(f.document.activeElement, f.input);
  f.close.focus(); assert.equal(f.key("Tab").defaultPrevented, false); modal.dispose();
});

test("disabled, hidden and inert controls cannot become Tab boundaries", () => {
  const f = fixture(); f.input.disabled = true; const hidden = f.panel.append(new Node(f.document, "button")); hidden.hidden = true;
  const inert = f.panel.append(new Node(f.document, "button", { inert: "" })); const modal = f.start();
  f.close.focus(); f.key("Tab"); assert.equal(f.document.activeElement, f.first); assert.notEqual(f.document.activeElement, inert); modal.dispose();
});

test("an empty panel receives temporary tabindex with exact cleanup", () => {
  const f = fixture(); for (const child of [...f.panel.children]) f.panel.remove(child);
  const modal = f.start(); assert.equal(f.document.activeElement, f.panel); assert.equal(f.panel.getAttribute("tabindex"), "-1");
  assert.equal(f.key("Tab").defaultPrevented, true); modal.dispose(); assert.equal(f.panel.hasAttribute("tabindex"), false);
});

test("preexisting panel tabindex survives lifecycle", () => {
  const f = fixture(); f.panel.setAttribute("tabindex", "-1"); for (const child of [...f.panel.children]) f.panel.remove(child);
  const modal = f.start(); modal.dispose(); assert.equal(f.panel.getAttribute("tabindex"), "-1");
});

test("unexpected focus outside the sheet is redirected without recursion", () => {
  const f = fixture(); const modal = f.start(); const outside = f.document.body.append(new Node(f.document, "button"));
  outside.focus(); assert.equal(f.document.activeElement, f.close); f.mutate(); assert.equal(outside.inert, true); modal.dispose();
});

test("Escape closes once and stops later window listeners", () => {
  const f = fixture(); let backgroundKeys = 0;
  f.view.addEventListener("keydown", () => backgroundKeys++);
  const modal = f.start();
  const event = f.key("Escape"); f.key("Escape"); assert.equal(f.closes, 1);
  assert.equal(event.defaultPrevented, true); assert.equal(backgroundKeys, 0); modal.dispose();
});

test("composition Escape is left to the input method", () => {
  const f = fixture(); const modal = f.start(); const event = f.key("Escape", { isComposing: true });
  assert.equal(f.closes, 0); assert.equal(event.defaultPrevented, false); modal.dispose();
});

test("semantic superior present at opening receives priority before any autofocus", () => {
  const f = fixture(); const upper = f.app.append(new Node(f.document, "section", { role: "dialog", "aria-modal": "true" }));
  const control = upper.append(new Node(f.document, "button")); control.focus(); const modal = f.start();
  assert.equal(modal.isActive(), true); assert.equal(f.app.inert, false); assert.equal(f.document.activeElement, control);
  assert.equal(f.key("Escape").defaultPrevented, false); assert.equal(f.closes, 0); modal.dispose(); assert.equal(f.document.activeElement, control);
});

test("new superior inside an owned inert root is detected synchronously and unlocked", () => {
  const f = fixture(); const modal = f.start();
  const upper = f.app.append(new Node(f.document, "section", { role: "alertdialog", "aria-modal": "true" }));
  const control = upper.append(new Node(f.document, "button"));
  // The observer has not run. A key event itself must reconcile priority.
  assert.equal(f.key("Tab").defaultPrevented, false); assert.equal(f.app.inert, false); control.focus();
  assert.equal(f.document.activeElement, control); assert.equal(modal.isActive(), true); modal.dispose();
});

test("native-modal priority also applies to a dialog nested inside the sheet", () => {
  const f = fixture(); const modal = f.start(); const upper = f.panel.append(new Node(f.document, "dialog")); upper.nativeModal = true;
  const control = upper.append(new Node(f.document, "button")); control.focus();
  assert.equal(f.document.activeElement, control); assert.equal(f.key("Escape").defaultPrevented, false);
  assert.equal(f.closes, 0); assert.equal(f.app.inert, false); modal.dispose();
});

test("closing the superior resumes the same session without a second active notification", () => {
  const f = fixture(); const modal = f.start(); const upper = f.document.body.append(new Node(f.document, "dialog")); upper.nativeModal = true;
  const control = upper.append(new Node(f.document, "button")); control.focus(); f.mutate();
  f.document.body.remove(upper); f.document.activeElement = f.document.body; f.mutate();
  assert.equal(f.document.activeElement, f.close); assert.equal(f.app.inert, true); assert.deepEqual(f.changes, [true]); modal.dispose();
});

test("one Escape can close the superior without closing the sheet or executing editor shortcuts", () => {
  const f = fixture(); const modal = f.start(); let editorActions = 0; let superiorCloses = 0;
  const upper = f.document.body.append(new Node(f.document, "dialog")); upper.nativeModal = true;
  const control = upper.append(new Node(f.document, "button")); control.focus();
  f.view.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { superiorCloses++; f.document.body.remove(upper); f.document.activeElement = f.document.body; }
  }, true);
  f.view.addEventListener("keydown", () => { if (!modal.isActive()) editorActions++; });
  f.key("Escape"); assert.equal(superiorCloses, 1); assert.equal(f.closes, 0); assert.equal(editorActions, 0);
  assert.equal(f.document.activeElement, f.close); modal.dispose();
});

test("hidden semantic dialogs and nonmodal native dialogs do not steal modality", () => {
  const f = fixture(); const hidden = f.document.body.append(new Node(f.document, "div", { role: "dialog", "aria-modal": "true" })); hidden.hidden = true;
  const nonmodal = f.document.body.append(new Node(f.document, "dialog")); nonmodal.nativeModal = false;
  const modal = f.start(); assert.equal(f.document.activeElement, f.close); assert.equal(f.app.inert, true); modal.dispose();
});

test("an ARIA dialog under an aria-hidden ancestor does not suspend the sheet", () => {
  const f = fixture();
  const wrapper = f.document.body.append(new Node(f.document, "div", { "aria-hidden": "true" }));
  wrapper.append(new Node(f.document, "section", { role: "dialog", "aria-modal": "true" }));
  const modal = f.start();
  assert.equal(modal.isActive(), true); assert.equal(f.document.activeElement, f.close);
  assert.equal(f.app.inert, true); assert.equal(wrapper.inert, true);
  assert.equal(f.key("Escape").defaultPrevented, true); assert.equal(f.closes, 1); modal.dispose();
});

test("a true native modal retains priority under an aria-hidden ancestor", () => {
  const f = fixture();
  const wrapper = f.document.body.append(new Node(f.document, "div", { "aria-hidden": "true" }));
  const upper = wrapper.append(new Node(f.document, "dialog")); upper.nativeModal = true;
  const control = upper.append(new Node(f.document, "button")); control.focus();
  const modal = f.start();
  assert.equal(modal.isActive(), true); assert.equal(f.document.activeElement, control);
  assert.equal(f.app.inert, false); assert.equal(wrapper.inert, false);
  assert.equal(f.key("Escape").defaultPrevented, false); assert.equal(f.closes, 0); modal.dispose();
});

test("loss of browser document focus never causes autofocus or redirection", () => {
  const f = fixture(); f.document.focused = false; const modal = f.start();
  assert.equal(f.document.activeElement, f.opener);
  f.document.emit("focusin", { target: f.document.body }); assert.equal(f.document.activeElement, f.opener);
  modal.dispose(); assert.equal(f.document.activeElement, f.opener);
});

test("normal dispose restores the connected opener after releasing inert", () => {
  const f = fixture(); const modal = f.start(); modal.dispose();
  assert.equal(f.document.activeElement, f.opener); assert.equal(f.app.inert, false); assert.deepEqual(f.changes, [true, false]);
});

test("missing, hidden, disabled or inert opener uses a visible Builder fallback", () => {
  for (const kind of ["removed", "hidden", "disabled", "inert"]) {
    const f = fixture(); const modal = f.start();
    if (kind === "removed") f.app.remove(f.opener);
    if (kind === "hidden") f.opener.hidden = true;
    if (kind === "disabled") f.opener.disabled = true;
    if (kind === "inert") f.opener.setAttribute("inert", "external");
    modal.dispose(); assert.equal(f.document.activeElement, f.fallback, kind);
  }
});

test("an intentional external focus is not stolen on dispose", () => {
  const f = fixture(); const modal = f.start();
  const external = f.document.body.append(new Node(f.document, "button"));
  f.document.activeElement = external; modal.dispose(); assert.equal(f.document.activeElement, external);
});

test("an external hidden active element is not mistaken for a meaningful focus to preserve", () => {
  const f = fixture(); const modal = f.start(); const external = f.document.body.append(new Node(f.document, "button"));
  external.hidden = true; f.document.activeElement = external; modal.dispose(); assert.equal(f.document.activeElement, f.opener);
});

test("unmount dispose can explicitly suppress all focus restoration", () => {
  const f = fixture(); const modal = f.start(); const before = f.document.activeElement;
  modal.dispose({ restoreFocus: false }); assert.equal(f.document.activeElement, before); assert.equal(f.app.inert, false);
  f.lateMutations(); f.view.emit("resize"); assert.equal(f.document.activeElement, before);
});

test("breakpoint transitions release locks and reactivation is singular", () => {
  const f = fixture(); const modal = f.start();
  f.resize(901); assert.equal(modal.isActive(), false); assert.equal(f.app.inert, false); assert.equal(f.document.activeElement, f.opener);
  f.resize(900); f.mutate(); assert.equal(modal.isActive(), true); assert.equal(f.document.activeElement, f.close);
  assert.deepEqual(f.changes, [true, false, true]); assert.equal(f.view.count("keydown"), 1); modal.dispose();
});

test("cleanup is idempotent and removes all owned listeners and observer effects", () => {
  const f = fixture(); const modal = f.start(); modal.dispose(); modal.dispose();
  assert.equal(f.view.count("keydown"), 0); assert.equal(f.view.count("resize"), 0); assert.equal(f.document.count("focusin"), 0); assert.equal(f.media.count("change"), 0);
  f.lateMutations(); f.key("Escape"); assert.equal(f.closes, 0); assert.equal(f.app.inert, false); assert.deepEqual(f.changes, [true, false]);
});

test("isActive synchronously releases a disconnected sheet and never reactivates after disposal", () => {
  const f = fixture(); const modal = f.start(); f.document.body.remove(f.layer);
  assert.equal(modal.isActive(), false); assert.equal(f.app.inert, false); modal.dispose();
  f.document.body.append(f.layer); f.lateMutations(); assert.equal(modal.isActive(), false);
});

test("consumer active-notification failure cannot leak background locks", () => {
  const f = fixture(); const modal = f.start({ onActiveChange() { throw new Error("consumer"); } });
  assert.equal(f.app.inert, true); modal.dispose(); assert.equal(f.app.inert, false);
});

test("a document without focus receives no redirected focus or Escape dismissal", () => {
  const f = fixture(); f.document.focused = false; const modal = f.start();
  assert.equal(f.document.activeElement, f.opener);
  assert.equal(f.key("Escape").defaultPrevented, false); assert.equal(f.closes, 0);
  modal.dispose(); assert.equal(f.document.activeElement, f.opener); assert.equal(f.app.inert, false);
});

test("a throwing fallback does not interrupt cleanup", () => {
  const f = fixture(); const modal = f.start({ fallbackFocus() { throw new Error("route removed"); } });
  f.app.remove(f.opener); assert.doesNotThrow(() => modal.dispose());
  assert.equal(f.app.inert, false); assert.equal(f.view.count("keydown"), 0);
});

test("a hidden mobile opener on desktop transition falls back without trapping the desktop", () => {
  const f = fixture(); const modal = f.start(); f.opener.display = "none"; f.resize(901);
  assert.equal(f.document.activeElement, f.fallback); assert.equal(modal.isActive(), false); assert.equal(f.app.inert, false); modal.dispose();
});

test("invalid registration is inert and safely disposable", () => {
  const modal = registerBuilderMobileModal(); assert.equal(modal.isActive(), false); modal.dispose();
});
