import { useAuth } from "../../Context/AuthContext";
import { useOrganizationResource } from "../../hooks/useOrganizationResource";
import { loadBusinessWorkspaceIdentity } from "../../services/BusinessWorkspaceProfile";
import { supabase } from "../../lib/supabase";
import { assignedDiscoverySector, isAuthorizedBusiness, isBarberIndustry } from "./businessExperience.js";

async function loadDiscoverySector(organizationId) {
  const { data, count, error } = await supabase.from("discovery_templates")
    .select("id,description", { count: "exact" })
    .eq("organization_id", organizationId)
    .eq("status", "published")
    .not("published_at", "is", null)
    .like("description", "[DIAG-01A:%")
    .limit(64);
  if (error) throw error;
  // A truncated assignment can conceal a conflicting sector.
  return Array.isArray(data) && count === data.length ? assignedDiscoverySector(data) : "";
}

export function useBusinessExperience(knownProfile) {
  const auth = useAuth();
  const isBusiness = isAuthorizedBusiness(auth);
  const profileId = isBusiness && !knownProfile && auth.canAccess("clients") ? auth.organization.id : null;
  const actorId = auth.session?.user?.id;
  const identity = useOrganizationResource(profileId, loadBusinessWorkspaceIdentity, null, actorId);
  const { data, loading, error } = knownProfile || identity;
  const industry = isBusiness ? data?.industry || "" : "";
  const discoveryId = isBusiness && !industry && !loading && !error && auth.canAccess("discovery")
    ? auth.organization.id : null;
  const { data: sector } = useOrganizationResource(discoveryId, loadDiscoverySector, "", actorId);
  return {
    isBusiness,
    isBarber: isBusiness && (industry ? isBarberIndustry(industry) : sector === "barberia"),
    businessName: isBusiness ? data?.company_name || auth.organization.name || "" : "",
    industry,
  };
}
