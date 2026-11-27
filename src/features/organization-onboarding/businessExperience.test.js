import test from "node:test";
import assert from "node:assert/strict";
import { assignedDiscoverySector, businessWelcome, isAuthorizedBusiness, isBarberIndustry } from "./businessExperience.js";

test("business presentation requires the authenticated member of the current organization", () => {
  const auth = {
    identityStatus: "authorized", session: { user: { id: "owner" } },
    organization: { id: "shop", organization_type: "business" },
    membership: { user_id: "owner", organization_id: "shop" },
  };
  assert.equal(isAuthorizedBusiness(auth), true);
  assert.equal(isAuthorizedBusiness({ ...auth, identityStatus: "resolving" }), false);
  assert.equal(isAuthorizedBusiness({ ...auth, session: { user: { id: "another" } } }), false);
  assert.equal(isAuthorizedBusiness({ ...auth, organization: { id: "other", organization_type: "business" } }), false);
  assert.equal(isAuthorizedBusiness({ ...auth, organization: { id: "shop", organization_type: "internal" } }), false);
  assert.equal(isAuthorizedBusiness({ ...auth, session: { user: { id: "owner", is_anonymous: true } } }), false);
});

test("only an explicit barber industry activates barber content", () => {
  for (const value of [" BARBERÍA ", "barber", "Barber Shop", "barbershop"]) assert.equal(isBarberIndustry(value), true);
  for (const value of [undefined, "beauty", "no es una barbería", "barbero@example.com"]) assert.equal(isBarberIndustry(value), false);
});

test("business starters use only authorized Orb reads and retain the selected industry", () => {
  assert.deepEqual(businessWelcome(true, () => false), []);
  assert.deepEqual(businessWelcome(true, key => key === "calendar").map(item => item.capability), ["list_calendar_items"]);
  assert.match(businessWelcome(true, key => key === "discovery")[0].text, /mi barbería/);
  assert.match(businessWelcome(false, key => key === "discovery")[0].text, /mi negocio/);
});

test("Discovery guidance requires a complete unambiguous sector assignment", () => {
  const row = (id, sector) => ({ id, description: `[DIAG-01A:v1:${sector}]\nOrientación` });
  assert.equal(assignedDiscoverySector([row("1", "barberia"), row("2", "barberia")]), "barberia");
  assert.equal(assignedDiscoverySector([row("1", "barberia"), row("2", "peluqueria")]), "");
  assert.equal(assignedDiscoverySector([row("1", "barberia"), {id: "2", description: "[DIAG-01A:v2:barberia]"}]), "");
  assert.equal(assignedDiscoverySector([]), "");
  assert.equal(assignedDiscoverySector([row(null, "barberia")]), "");
});
