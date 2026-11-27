import { readAdaptiveSector } from "../discovery-execution/adaptive/sectorMarker.js";

const businessTypes = new Set(["business", "client"]);
const barberIndustries = new Set(["barber", "barberia", "barbershop", "barber shop"]);

export function isBarberIndustry(industry) {
  if (typeof industry !== "string") return false;
  const value = industry.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
  return barberIndustries.has(value);
}

export function isAuthorizedBusiness({ identityStatus, organization, session, membership }) {
  const actor = session?.user;
  return identityStatus === "authorized" && Boolean(actor?.id && organization?.id)
    && actor.is_anonymous !== true && businessTypes.has(organization.organization_type)
    && membership?.user_id === actor.id && membership.organization_id === organization.id;
}

export function businessWelcome(isBarber, canAccess) {
  const subject = isBarber ? "mi barbería" : "mi negocio";
  const options = [
    ["calendar", "list_calendar_items", "¿Qué tengo en mi agenda y qué debo preparar?"],
    ["clients", "list_clients", `¿Qué información de mis clientes me ayuda a dar seguimiento en ${subject}?`],
    ["discovery", "get_discovery_summary", `Resume el diagnóstico más reciente de ${subject}.`],
    ["area_score", "get_score_breakdown", "Explícame los resultados disponibles de mi evaluación."],
  ];
  return options.filter(([permission]) => canAccess(permission))
    .map(([, capability, text]) => ({ capability, text }));
}

// Template assignment selects guidance only. The saved business profile remains authoritative.
export function assignedDiscoverySector(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return "";
  const sectors = new Set();
  for (const row of rows) {
    if (!row?.id || typeof row.description !== "string") return "";
    const sector = readAdaptiveSector(row.description);
    if (!sector) return "";
    sectors.add(sector);
  }
  return sectors.size === 1 ? [...sectors][0] : "";
}
