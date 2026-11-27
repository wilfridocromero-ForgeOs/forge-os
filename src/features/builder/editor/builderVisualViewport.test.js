import assert from "node:assert/strict";
import test from "node:test";
import { registerBuilderVisualViewport } from "./builderVisualViewport.js";

// Geometry/focus are explicit inputs. These tests do not emulate Android, browser layout or native scrolling.
class Events {
  listeners = new Map();
  addEventListener(type, handler) { const set = this.listeners.get(type) || new Set(); set.add(handler); this.listeners.set(type, set); }
  removeEventListener(type, handler) { this.listeners.get(type)?.delete(handler); }
  emit(type) { for (const handler of [...(this.listeners.get(type) || [])]) handler({ type }); }
  count(type) { return this.listeners.get(type)?.size || 0; }
}
class Style {
  properties = new Map();
  getPropertyValue(name) { return this.properties.get(name)?.value || ""; }
  getPropertyPriority(name) { return this.properties.get(name)?.priority || ""; }
  setProperty(name, value, priority = "") { this.properties.set(name, { value, priority }); }
  removeProperty(name) { this.properties.delete(name); }
}
class Node extends Events {
  constructor(document, parent = null, kind = "") {
    super(); this.ownerDocument = document; this.parent = parent; this.kind = kind; this.attrs = new Map(); this.style = new Style();
    this.isConnected = true; this.display = "block"; this.visibility = "visible"; this.scrollTop = 0; this.scrollLeft = 0;
    this.rect = { left: 0, top: 0, right: 390, bottom: 300 };
  }
  getAttribute(name) { return this.attrs.get(name) ?? null; }
  setAttribute(name, value) { this.attrs.set(name, value); }
  removeAttribute(name) { this.attrs.delete(name); }
  getClientRects() { return this.isConnected && this.display !== "none" ? [this.rect] : []; }
  getBoundingClientRect() { return this.rect; }
  contains(node) { while (node) { if (node === this) return true; node = node.parent; } return false; }
  closest(selector) {
    for (let node = this; node; node = node.parent) {
      if (selector === '[hidden],[aria-hidden="true"],[inert]' &&
          (node.attrs.has("hidden") || node.attrs.get("aria-hidden") === "true" || node.attrs.has("inert"))) return node;
      if (selector === '[aria-modal="true"]' && node.attrs.get("aria-modal") === "true") return node;
      if (selector === ".landing-floating-panel-content,.orvesen-mobile-add-scroll" && ["quick-scroll", "add-scroll"].includes(node.kind)) return node;
    }
    return null;
  }
}
function fixture({ width = 390, height = 844, vv = {}, missingViewport = false } = {}) {
  const document = { documentElement: { clientWidth: width, clientHeight: height }, focused: true, hasFocus() { return this.focused; },
    nativeModal: false, querySelector() { return this.nativeModal ? {} : null; } };
  const view = new Events(), viewport = new Events(), frames = new Map(); let sequence = 0;
  Object.assign(viewport, { width, height, offsetLeft: 0, offsetTop: 0 }, vv);
  view.visualViewport = missingViewport ? null : viewport; document.defaultView = view;
  view.getComputedStyle = (node) => ({ display: node.display, visibility: node.visibility });
  view.requestAnimationFrame = (callback) => { const id = sequence++; frames.set(id, callback); return id; };
  view.cancelAnimationFrame = (id) => frames.delete(id);
  const panel = new Node(document), area = new Node(document, panel, "quick-scroll"), field = new Node(document, area);
  document.activeElement = null;
  const calls = [];
  return { document, view, viewport, panel, area, field, frames, calls,
    start(options = {}) { return registerBuilderVisualViewport(panel, { view, onResize: (value) => calls.push(value), ...options }); },
    flush() { const queued = [...frames.values()]; frames.clear(); for (const callback of queued) callback(); },
  };
}
const attr = (f) => f.panel.getAttribute("data-builder-visual-viewport");
const value = (f, suffix) => f.panel.style.getPropertyValue(`--builder-vv-${suffix}`);

test("normal and absent VisualViewport have no geometry override", () => {
  for (const missingViewport of [false, true]) {
    const f = fixture({ missingViewport }), scope = f.start();
    assert.equal(attr(f), null); assert.equal(f.panel.style.properties.size, 0); assert.equal(scope.sync(), false);
    assert.equal(f.view.count("resize"), 1);
    scope.dispose();
  }
});
test("without VisualViewport the host still receives initial sync and normal window resize", () => {
  const f = fixture({ missingViewport: true }), seen = [];
  const scope = f.start({ onResize: (state) => seen.push(state) });
  assert.deepEqual(seen, [{ active: false, rect: null }]);
  f.view.emit("resize"); assert.equal(f.frames.size, 1); f.flush();
  assert.deepEqual(seen, [{ active: false, rect: null }, { active: false, rect: null }]);
  assert.equal(attr(f), null); assert.equal(f.panel.style.properties.size, 0);
  scope.dispose(); assert.equal(f.view.count("resize"), 0); assert.equal(f.panel.count("focusin"), 0);
});
test("initial reduced bounds publish synchronously and preserve raw pan offsets", () => {
  const f = fixture({ vv: { width: 195, height: 300, offsetLeft: 97.5, offsetTop: 24 } }), scope = f.start();
  assert.equal(attr(f), "true"); assert.equal(value(f, "left"), "97.5px"); assert.equal(value(f, "top"), "24px");
  assert.equal(value(f, "width"), "195px"); assert.equal(value(f, "height"), "300px"); assert.equal(f.frames.size, 0); scope.dispose();
});
test("offset-only and fractional raw bounds are retained without layout clamping", () => {
  const f = fixture({ vv: { offsetLeft: 24.5, offsetTop: 10.25 } }), scope = f.start();
  assert.equal(value(f, "left"), "24.5px"); assert.equal(value(f, "width"), "390px"); scope.dispose();
});
test("one CSS pixel tolerance avoids normal viewport noise", () => {
  const f = fixture({ vv: { width: 389, height: 843, offsetLeft: 1, offsetTop: -1 } }), scope = f.start();
  assert.equal(attr(f), null); f.viewport.height = 842.9; scope.sync(); assert.equal(attr(f), "true"); scope.dispose();
});
test("invalid or empty measurements never apply CSS values", () => {
  for (const vv of [{ width: 0 }, { height: -1 }, { offsetTop: NaN }, { width: Infinity }]) {
    const f = fixture({ vv }), scope = f.start(); assert.equal(attr(f), null); assert.equal(f.panel.style.properties.size, 0); scope.dispose();
  }
});
test("CSS is applied before the host callback, including restoration on normal resize", () => {
  const f = fixture({ vv: { height: 300 } }); const seen = [];
  const scope = f.start({ onResize: ({ active }) => seen.push([active, attr(f), value(f, "height")]) });
  f.viewport.height = 844; f.viewport.emit("resize"); f.flush();
  assert.deepEqual(seen, [[true, "true", "300px"], [false, null, ""]]); scope.dispose();
});
test("resize and scroll coalesce one rAF that reads fresh measurements", () => {
  const f = fixture(), scope = f.start(); f.viewport.height = 400;
  f.viewport.emit("resize"); f.viewport.emit("scroll"); f.view.emit("resize"); assert.equal(f.frames.size, 1);
  f.viewport.height = 300; f.viewport.offsetTop = 24; f.flush(); assert.equal(value(f, "height"), "300px"); assert.equal(value(f, "top"), "24px"); scope.dispose();
});
test("normal geometry after a breakpoint change leaves original host containment enabled", () => {
  const f = fixture({ vv: { height: 300 } }), scope = f.start();
  Object.assign(f.document.documentElement, { clientWidth: 901, clientHeight: 1000 });
  Object.assign(f.viewport, { width: 901, height: 1000 }); f.view.emit("resize"); f.flush();
  assert.equal(attr(f), null); assert.equal(f.calls.at(-1).active, false); scope.dispose();
});
test("hidden, inert, disconnected or CSS invisible panels perform no host callback or focus scroll", () => {
  for (const kind of ["hidden", "inert", "display", "visibility", "disconnected"]) {
    const f = fixture({ vv: { height: 300 } });
    if (kind === "hidden") f.panel.setAttribute("aria-hidden", "true");
    if (kind === "inert") f.panel.setAttribute("inert", "");
    if (kind === "display") f.panel.display = "none";
    if (kind === "visibility") f.panel.visibility = "hidden";
    if (kind === "disconnected") f.panel.isConnected = false;
    const scope = f.start(); assert.equal(attr(f), null); assert.equal(f.calls.length, 0); assert.equal(f.area.scrollTop, 0); scope.dispose();
  }
});
test("hiding an active panel removes only its owned geometry", () => {
  const f = fixture({ vv: { height: 300 } }), scope = f.start(); f.panel.display = "none"; f.viewport.emit("resize"); f.flush();
  assert.equal(attr(f), null); assert.equal(f.panel.style.properties.size, 0); scope.dispose();
});
test("cleanup restores preexisting attributes and CSS priorities without touching unrelated properties", () => {
  const f = fixture({ vv: { height: 300 } });
  f.panel.setAttribute("data-builder-visual-viewport", "prior"); f.panel.style.setProperty("--builder-vv-top", "8px", "important");
  f.panel.style.setProperty("color", "red"); const scope = f.start(); scope.dispose(); scope.dispose();
  assert.equal(attr(f), "prior"); assert.equal(value(f, "top"), "8px"); assert.equal(f.panel.style.getPropertyPriority("--builder-vv-top"), "important");
  assert.equal(f.panel.style.getPropertyValue("color"), "red");
});
test("external ownership changes survive cleanup", () => {
  const f = fixture({ vv: { height: 300 } }), scope = f.start();
  f.panel.setAttribute("data-builder-visual-viewport", "external"); f.panel.style.setProperty("--builder-vv-top", "99px"); scope.dispose();
  assert.equal(attr(f), "external"); assert.equal(value(f, "top"), "99px");
});
test("dispose cancels rAF zero, all listeners and late work", () => {
  const f = fixture(), scope = f.start(); f.viewport.emit("resize"); const late = [...f.frames.values()][0]; scope.dispose();
  assert.equal(f.frames.size, 0); assert.equal(f.viewport.count("resize"), 0); assert.equal(f.viewport.count("scroll"), 0);
  assert.equal(f.view.count("resize"), 0); assert.equal(f.panel.count("focusin"), 0);
  f.viewport.height = 300; late(); assert.equal(attr(f), null); assert.equal(scope.sync(), false);
});
test("newly focused clipped controls scroll only their approved inner area", () => {
  for (const kind of ["quick-scroll", "add-scroll"]) {
    const f = fixture({ vv: { height: 300 } }); f.area.kind = kind;
    const scope = f.start(); f.document.activeElement = f.field; f.field.rect = { left: 12, right: 100, top: 310, bottom: 350 };
    f.panel.emit("focusin"); assert.equal(f.area.scrollTop, 0); f.flush();
    assert.equal(f.area.scrollTop, 62); assert.equal(f.document.activeElement, f.field); assert.equal(f.panel.scrollTop, 0); scope.dispose();
  }
});
test("an already visible clicked control receives no scroll or focus change", () => {
  const f = fixture({ vv: { height: 300 } }); f.document.activeElement = f.field;
  f.field.rect = { left: 20, right: 100, top: 20, bottom: 60 }; const scope = f.start(); f.panel.emit("focusin"); f.flush();
  assert.equal(f.area.scrollTop, 0); assert.equal(f.area.scrollLeft, 0); assert.equal(f.document.activeElement, f.field); scope.dispose();
});
test("top and horizontal clipping use twelve CSS pixels within the local area", () => {
  const f = fixture({ vv: { height: 300, offsetTop: 24 } }); f.document.activeElement = f.field;
  f.area.scrollTop = 100; f.area.scrollLeft = 100; f.field.rect = { left: 0, right: 50, top: 10, bottom: 40 };
  const scope = f.start(); assert.equal(f.area.scrollTop, 74); assert.equal(f.area.scrollLeft, 88); scope.dispose();
});
test("normal viewport, unrelated areas and external focus never scroll", () => {
  for (const kind of ["normal", "other-area", "outside"]) {
    const f = fixture({ vv: kind === "normal" ? {} : { height: 300 } });
    f.field.rect = { left: 12, right: 100, top: 400, bottom: 440 };
    if (kind === "other-area") f.area.kind = "unrelated";
    f.document.activeElement = kind === "outside" ? new Node(f.document) : f.field;
    const scope = f.start(); assert.equal(f.area.scrollTop, 0); scope.dispose();
  }
});
test("native superior, nested ARIA modal and unfocused document prevent background scrolling", () => {
  for (const kind of ["native", "aria", "unfocused"]) {
    const f = fixture({ vv: { height: 300 } }); f.document.activeElement = f.field;
    f.field.rect = { left: 12, right: 100, top: 400, bottom: 440 };
    if (kind === "native") f.document.nativeModal = true;
    if (kind === "aria") f.area.setAttribute("aria-modal", "true");
    if (kind === "unfocused") f.document.focused = false;
    const scope = f.start(); assert.equal(f.area.scrollTop, 0); assert.equal(f.document.activeElement, f.field); scope.dispose();
  }
});
test("host callback errors cannot strand styles or listeners", () => {
  const f = fixture({ vv: { height: 300 } }), scope = f.start({ onResize() { throw new Error("host"); } });
  scope.dispose(); assert.equal(attr(f), null); assert.equal(f.view.count("resize"), 0);
});
