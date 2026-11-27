import { supabase } from "../lib/supabase";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IDENTITY = "company_name,industry";
const PROFILE = "company_name,industry,contact_name,email,phone,website,status,score";

async function readWorkspace(organizationId, fields) {
  if (!UUID.test(organizationId)) throw new Error("Se necesita una organización activa.");

  // A CRM workspace link alone does not identify who supplied the record.
  // PostgREST enforces the caller's RLS on the source organization as well.
  const { data, error } = await supabase.from("clients")
    .select(fields + ",source:organizations!clients_organization_id_fkey!inner(id,organization_type)")
    .eq("workspace_organization_id", organizationId)
    .or(`id.eq.${organizationId},organization_type.eq.internal`, { referencedTable: "source" })
    .maybeSingle();
  if (error) throw new Error("No se pudo verificar el perfil de esta empresa.");
  if (!data) return null;
  const { source, ...profile } = data;
  if (!source?.id || (source.id !== organizationId && source.organization_type !== "internal")) {
    throw new Error("El origen del perfil empresarial no está verificado.");
  }
  return profile;
}

export function loadBusinessWorkspaceIdentity(organizationId) {
  return readWorkspace(organizationId, IDENTITY);
}

export function loadBusinessWorkspaceProfile(organizationId) {
  return readWorkspace(organizationId, PROFILE);
}
