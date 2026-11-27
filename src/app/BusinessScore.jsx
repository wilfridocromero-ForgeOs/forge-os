import { Link } from "react-router-dom";
import { useOrganizationResource } from "../hooks/useOrganizationResource";

import Card from "../components/ui/Card";
import Page from "../components/ui/Page";
import BusinessScoreSummary from "../components/business/BusinessScoreSummary";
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

  return (
    <Page className="space-y-5">
      <div><p className="text-xs uppercase tracking-[0.3em] text-zinc-500">Inteligencia del negocio</p><h1 className="mt-2 text-3xl font-semibold text-white">Business Score</h1><p className="mt-2 text-zinc-400">Consulta el estado de la evaluación y la información de tu ficha empresarial.</p></div>
      {message && <div className="rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-sm text-zinc-300">{message}</div>}
      <BusinessScoreSummary business={business} businessName={businessName} loading={loading} />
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

function Item({ text }) { return <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 text-sm text-zinc-300">{text}</div>; }
