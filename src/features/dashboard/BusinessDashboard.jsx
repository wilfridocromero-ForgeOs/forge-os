import { Link } from "react-router-dom";
import { ArrowUpRight, CalendarDays, ClipboardList, Scissors, Settings2, Sparkles, TrendingUp, Users } from "lucide-react";
import Page from "../../components/ui/Page";
import "./BusinessDashboard.css";
import Card from "../../components/ui/Card";
import { useAuth } from "../../Context/AuthContext";
import { CAPABILITIES } from "../../config/capabilities";
import { useOrganizationResource } from "../../hooks/useOrganizationResource";
import { useBusinessExperience } from "../organization-onboarding/useBusinessExperience";
import { supabase } from "../../lib/supabase";

async function loadUpcoming(organizationId) {
  const { data, error } = await supabase.from("calendar_events")
    .select("id,title,starts_at,all_day")
    .eq("organization_id", organizationId)
    .eq("status", "scheduled")
    .gte("starts_at", new Date().toISOString())
    .order("starts_at").order("id").limit(3);
  if (error) throw error;
  return data;
}

function BusinessLink({ to, icon: Icon, title, description }) {
  return <Link to={to} className="business-home-link">
    <Icon aria-hidden="true" size={21} />
    <span><strong>{title}</strong><small>{description}</small></span>
    <ArrowUpRight aria-hidden="true" size={16} />
  </Link>;
}

export default function BusinessDashboard() {
  const { organization, displayName, canAccess, hasCapability } = useAuth();
  const { isBarber, businessName } = useBusinessExperience();
  const calendar = canAccess("calendar");
  const { data: events, loading, error } = useOrganizationResource(calendar ? organization.id : null, loadUpcoming, null);
  return <Page className="dashboard-v2 business-home">
    <header className="dashboard-briefing"><div>
      <p className="dashboard-kicker">{businessName}</p>
      <h1>{isBarber ? "Mi barbería" : "Mi negocio"}</h1>
      <p>Hola, {displayName}. {isBarber ? "Organiza tu agenda y da seguimiento a quienes pasan por tu silla." : "Consulta tu agenda y organiza el trabajo de tu negocio."}</p>
    </div>{isBarber && <Scissors size={30} className="business-home-mark" aria-hidden="true" />}</header>

    {calendar && <Card hover={false} contentClassName="p-5 sm:p-6">
      <div className="dashboard-section-heading"><div><p>Agenda</p><h2>Próximos eventos</h2></div>
        <Link to="/calendario">Abrir Calendar <ArrowUpRight aria-hidden="true" size={15} /></Link></div>
      {loading ? <p role="status" className="business-home-note">Cargando tu agenda…</p>
        : error ? <p role="alert" className="business-home-note">No pudimos consultar tu agenda.</p>
        : events?.length ? <ul className="business-home-events">{events.map(event => <li key={event.id}>
          <CalendarDays aria-hidden="true" size={18} /><span><strong>{event.title}</strong>
            <time dateTime={event.starts_at}>{new Intl.DateTimeFormat("es", {dateStyle: "medium", ...(!event.all_day && { timeStyle: "short" })}).format(new Date(event.starts_at))}</time></span>
        </li>)}</ul> : <p className="business-home-note">Aún no hay eventos programados en tu agenda.</p>}
    </Card>}

    <section aria-label="Herramientas del negocio" className="business-home-grid">
      <BusinessLink to="/orvesen-ia" icon={Sparkles} title="Hablar con Orb" description={isBarber ? "Consulta la agenda, el seguimiento de clientes y las prioridades de tu barbería." : "Consulta las prioridades y la actividad de tu negocio."} />
      {canAccess("clients") && <BusinessLink to="/clientes" icon={Users} title="Clientes 360°" description="Abre tus expedientes y notas de seguimiento." />}
      {canAccess("discovery") && <BusinessLink to="/discovery" icon={ClipboardList} title="Discovery" description={isBarber ? "Revisa la captación y el regreso de clientes a tu barbería." : "Inicia o retoma un diagnóstico del negocio."} />}
      {canAccess("area_score") && <BusinessLink to="/business-score" icon={TrendingUp} title="Business Score" description="Consulta las evaluaciones disponibles." />}
      {hasCapability(CAPABILITIES.manageOrganization) && <BusinessLink to="/configuracion/empresa" icon={Settings2} title="Mi empresa" description="Revisa el perfil comercial y configura tu espacio de trabajo." />}
    </section>
  </Page>;
}
