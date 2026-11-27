import { useEffect, useMemo, useState } from "react";

// Each transition gets its own identity, including A → B → A.
export function useOrganizationResource(organizationId, load, emptyValue, actorId = null) {
  const request = useMemo(() => ({ organizationId, actorId }), [organizationId, actorId]);
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!request.organizationId) return undefined;
    let active = true;
    Promise.resolve().then(() => load(request.organizationId)).then(
      (data) => { if (active) setResult({ request, data, error: "" }); },
      (reason) => {
        if (active) setResult({ request, data: emptyValue, error: reason?.message || "No se pudieron cargar los datos." });
      },
    );
    return () => { active = false; };
  }, [request, load, emptyValue]);
  if (!organizationId) return { data: emptyValue, loading: false, error: "" };
  if (result?.request !== request) return { data: emptyValue, loading: true, error: "" };
  return { data: result.data, loading: false, error: result.error };
}
