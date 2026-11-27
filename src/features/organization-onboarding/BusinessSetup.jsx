import { Link } from "react-router-dom";
import Card from "../../components/ui/Card";
import { useAuth } from "../../Context/AuthContext";
import { useOrganizationResource } from "../../hooks/useOrganizationResource";
import { loadBusinessWorkspaceProfile } from "../../services/BusinessWorkspaceProfile";

function Detail({ label, value }) {
  if (!value) return null;
  return <div className="min-w-0"><dt className="text-sm text-zinc-400">{label}</dt><dd className="mt-1 break-words text-white">{value}</dd></div>;
}

export default function BusinessSetup({ organization }) {
  const { canAccess, user } = useAuth();
  const canReadProfile = canAccess("clients");
  const { data, loading, error } = useOrganizationResource(canReadProfile ? organization.id : null, loadBusinessWorkspaceProfile, null, user?.id);
  return <div className="space-y-5">
    <Card hover={false} contentClassName="space-y-4 p-5 sm:p-6">
      <h2 className="text-lg font-semibold">Datos de tu negocio</h2>
      <dl className="grid min-w-0 gap-4 sm:grid-cols-2">
        <Detail label="Nombre registrado" value={organization.name} />
        {data?.company_name !== organization.name && <Detail label="Nombre comercial" value={data?.company_name} />}
        <Detail label="Industria" value={data?.industry} />
        <Detail label="Contacto" value={data?.contact_name} />
        <Detail label="Correo del negocio" value={data?.email} />
        <Detail label="Teléfono" value={data?.phone} />
        <Detail label="Sitio web" value={data?.website} />
      </dl>
      {loading && <p role="status" className="text-sm text-zinc-400">Consultando el perfil…</p>}
      {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
      {canReadProfile && !loading && !error && !data && <p className="text-sm text-zinc-300">Aún no hay una ficha comercial verificada disponible en este espacio.</p>}
      <p className="text-sm leading-6 text-zinc-400">La edición del nombre comercial y los datos de la empresa por su dueño está pendiente de habilitación.</p>
    </Card>
    <Card hover={false} contentClassName="space-y-3 p-5 sm:p-6">
      <h2 className="text-lg font-semibold">Primeros pasos</h2>
      <nav aria-label="Primeros pasos del negocio" className="grid gap-2">
        <Step to="/orvesen-ia" title="Hablar con Orb" detail="Cuéntale qué servicios ofreces y qué quieres conseguir." />
        {canAccess("discovery") && <Step to="/discovery" title="Revisar mi diagnóstico" detail="Consulta las evaluaciones asignadas a tu negocio." />}
        {canAccess("clients") && <Step to="/clientes" title="Abrir mis clientes" detail="Consulta los expedientes de tus clientes." />}
        {canAccess("calendar") && <Step to="/calendario" title="Abrir mi calendario" detail="Consulta y organiza tus eventos." />}
      </nav>
      <p className="pt-2 text-sm leading-6 text-zinc-400">La configuración de servicios, profesionales, horarios y publicación de la página de reservas estará disponible al habilitar las reservas del negocio.</p>
    </Card>
  </div>;
}

function Step({ to, title, detail }) {
  return <Link to={to} className="min-w-0 rounded-xl border border-zinc-700 px-4 py-3 hover:border-zinc-500 focus-visible:outline focus-visible:outline-2">
    <span className="block font-medium text-white">{title}</span>
    <span className="mt-1 block text-sm text-zinc-400">{detail}</span>
  </Link>;
}
