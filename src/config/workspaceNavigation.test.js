import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { navigationForWorkspace, quickActionsForWorkspace } from "./navigation.js";

function context(type, allowed = () => true) {
  return {
    session: { user: { id: "actor" } }, identityStatus: "authorized",
    organization: { id: "org", organization_type: type },
    membership: { user_id: "actor", organization_id: "org" },
    isInternalOrganization: type === "internal", canAccess: allowed, hasCapability: allowed,
  };
}

test("a business owner sees the day-to-day workspace and retains authorized advanced tools", () => {
  const groups = navigationForWorkspace(context("business"));
  assert.deepEqual(groups[0].items.map(x => x.to),
    ["/", "/orvesen-ia", "/calendario", "/clientes", "/configuracion/empresa"]);
  assert.deepEqual(groups[1].items.map(x => x.to), ["/discovery", "/business-score"]);
  assert.equal(groups[2].secondary, true);
  assert.ok(groups[2].items.some(x => x.to === "/construir"));
  assert.ok(groups.flatMap(g => g.items).every(x => x.to && x.icon && x.to !== "/orvesen-score"));
});

test("a member's grants filter destinations and creation shortcuts independently", () => {
  const auth = context("business", key => key === "clients");
  const paths = navigationForWorkspace(auth).flatMap(g => g.items.map(x => x.to));
  assert.ok(paths.includes("/clientes"));
  for (const path of ["/proyectos", "/discovery", "/construir", "/configuracion/empresa"]) {
    assert.ok(!paths.includes(path), path);
  }
  assert.deepEqual(quickActionsForWorkspace(auth).map(x => x.to), ["/clientes?new=1", "/calendario?new=1"]);
});

test("the administrative workspace retains its tools and unverified contexts do not inherit them", () => {
  const internal = navigationForWorkspace(context("internal"));
  const paths = internal.flatMap(g => g.items.map(x => x.to));
  assert.ok(paths.includes("/orvesen-score") && paths.includes("/construir"));
  assert.ok(!paths.includes("/business-score"));
  for (const auth of [
    context("pending"),
    { ...context("business"), membership: { user_id: "other", organization_id: "org" } },
    { ...context("business"), membership: { user_id: "actor", organization_id: "other" } },
    { ...context("business"), identityStatus: "resolving" },
    { ...context("business"), session: { user: { id: "actor", is_anonymous: true } } },
  ]) {
    assert.deepEqual(navigationForWorkspace(auth).flatMap(g => g.items.map(x => x.to)), ["/configuracion/cuenta"]);
    assert.deepEqual(quickActionsForWorkspace(auth), []);
  }
});

test("the module guard also protects direct entry to customer, discovery and project screens", () => {
  const router = readFileSync(new URL("../App.jsx", import.meta.url), "utf8");
  for (const [key, component] of [["clients","Clients"], ["clients","ClientProfile"], ["projects","Projects"], ["projects","ProjectPage"], ["discovery","DiscoveryExecution"]]) {
    assert.ok(router.includes(`<CapabilityRoute moduleKey="${key}"><${component} /></CapabilityRoute>`), component);
  }
});
