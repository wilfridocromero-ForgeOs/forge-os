import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useOrganizationResource } from "../hooks/useOrganizationResource";
import { Building2, CheckCircle2, ClipboardCheck, Target } from "lucide-react";

import Card from "../components/ui/Card";
import Page from "../components/ui/Page";
import OrvesenScore from "../components/business/OrvesenScore";
import { useAuth } from "../Context/AuthContext";
import { loadBusinessWorkspaceProfile } from "../services/BusinessWorkspaceProfile";
import { useBusinessExperience } from "../features/organization-onboarding/useBusinessExperience";
import { isAuthorizedBusiness } from "../features/organization-onboarding/businessExperience.js";
import { dimensions } from "../features/discovery-execution/adaptive/data.js";
import { scoreLabels } from "../features/discovery-execution/adaptive/engine.js";

export default function BusinessScore() {
  const auth = useAuth();
  const { canAccess } = auth;
  const profileId = isAuthorizedBusiness(auth) && canAccess("clients") ? auth.organization.id : null;
  const profile = useOrganizationResource(profileId, loadBusinessWorkspaceProfile, null, auth.session?.user?.id);
  const { data: business, loading, error: message } = profile;
  const { isBarber, businessName } = useBusinessExperience(profile);

  const completeness = useMemo(() => {
    if (!business) return null;
    const values = [business.company_name, business.contact_name, business.industry, business.email, business.phone, business.website];
    return Math.round((values.filter(Boolean).length / values.length) * 100);
  }, [business]);

  const score = business?.score > 0 ? business.score : null;

  return (
    <Page className="space-y-5">
      <div><p className="text-xs uppercase tracking-[0.3em] text-zinc-500">Inteligencia del negocio</p><h1 className="mt-2 text-3xl font-semibold text-white">Business Score</h1><p className="mt-2 text-zinc-400">Consulta la puntuación registrada y los datos disponibles en el perfil de tu negocio.</p></div>
      {message && <div className="rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-sm text-zinc-300">{message}</div>}
      <section className="grid gap-4 xl:grid-cols-[1fr_.8fr]">
        <OrvesenScore label="BUSINESS SCORE" score={score} max={1000} status={business?.status || "Evaluación pendiente"} description={score ? "Puntuación registrada en el perfil de este negocio." : "El Score estará disponible cuando exista un resultado verificado para este negocio."} loading={loading} compact />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-1">
          <Summary icon={Building2} label="Negocio" value={business?.company_name || businessName || "Vinculación pendiente"} />
          <Summary icon={CheckCircle2} label="Perfil completo" value={completeness == null ? "Desconocido" : `${completeness}%`} />
          <Summary icon={Target} label="Estado" value={business?.status || "Pendiente"} />
          <Summary icon={ClipboardCheck} label="Evaluación" value={score ? "Puntuación registrada" : "Sin resultado verificado"} />
        </div>
      </section>
      <Card hover={false} contentClassName="p-5 sm:p-6">
        <h2 className="text-lg font-semibold text-white">{isBarber ? "Qué evalúa Discovery en tu barbería" : "Aspectos del negocio"}</h2>
        <div className="mt-4 grid gap-3 md:grid-cols-2">{isBarber
          ? dimensions.map(dimension => <Item key={dimension.id} text={dimension.label} />)
          : <><Item text="Salud operativa y organización" /><Item text="Presencia digital y experiencia del cliente" /><Item text="Ventas, seguimiento y oportunidades" /><Item text="Procesos, documentación y próximos pasos" /></>}</div>
        {isBarber ? <details className="mt-5 text-sm leading-6 text-zinc-300">
          <summary className="cursor-pointer py-2 font-semibold">Cómo se interpretan las respuestas</summary>
          <p>Discovery elige las preguntas según las respuestas de cada evaluación. En el resultado puedes consultar el nivel de prácticas de cada área y cuántas respuestas lo sustentan.</p>
          <ul className="my-2 list-disc pl-5">{scoreLabels.map(label => <li key={label}>{label}</li>)}</ul>
          <p>Las respuestas desconocidas quedan pendientes. El Business Score global requiere un modelo de puntuación publicado para la barbería.</p>
        </details> : <p className="mt-5 text-sm leading-6 text-zinc-500">Esta vista consulta el perfil de la empresa. Un resultado de Discovery requiere una evaluación verificada.</p>}
        {isBarber && canAccess("discovery") && <div className="mt-3 flex flex-wrap gap-3">
          <Link className="inline-flex min-h-11 items-center rounded-xl border border-zinc-700 px-4 text-sm font-semibold" to="/discovery">Abrir Discovery</Link>
          <Link className="inline-flex min-h-11 items-center px-2 text-sm underline" to="/discovery?view=history">Consultar historial</Link>
        </div>}
      </Card>
    </Page>
  );
}

function Summary({ icon: Icon, label, value }) { return <Card hover={false} contentClassName="p-4"><div className="flex items-center justify-between"><p className="text-[11px] uppercase tracking-[0.22em] text-zinc-500">{label}</p><Icon size={16} className="text-zinc-500" /></div><p className="mt-3 text-base font-semibold text-white">{value}</p></Card>; }
function Item({ text }) { return <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 text-sm text-zinc-300">{text}</div>; }
