import { Building2, CheckCircle2, ClipboardCheck, Target } from "lucide-react";
import Card from "../ui/Card";
import OrvesenScore from "./OrvesenScore";

function profileIndicator(value) {
  if (value == null) return "Sin dato";
  // PostgREST returns clients.score as a JSON number (PostgreSQL integer).
  if (!Number.isInteger(value) || value < -2147483648 || value > 2147483647) return "Formato no reconocido";
  return String(value);
}

export default function BusinessScoreSummary({ business, businessName, loading }) {
  const fields = business && [business.company_name, business.contact_name, business.industry, business.email, business.phone, business.website];
  const completeness = fields && Math.round(fields.filter(Boolean).length / fields.length * 100);
  return <section className="grid gap-4 xl:grid-cols-[1fr_.8fr]">
    <OrvesenScore label="BUSINESS SCORE" score={null} status="Evaluación pendiente"
      description="Sin resultado verificado. Aquí aparecerá la evaluación global del negocio cuando esté acreditada." compact />
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-1">
      <Summary icon={Building2} label="Negocio" value={business?.company_name || businessName || "Vinculación pendiente"} />
      <Summary icon={CheckCircle2} label="Perfil completo" value={completeness == null ? "Desconocido" : `${completeness}%`} />
      <Summary icon={Target} label="Estado de la ficha" value={business?.status || "Pendiente"} />
      <Summary icon={ClipboardCheck} label="Indicador histórico de la ficha CRM"
        value={loading ? "Consultando…" : profileIndicator(business?.score)}
        detail={!loading && business?.score === 0 ? "La ficha utiliza 0 como valor inicial." : null} />
    </div>
  </section>;
}

function Summary({ icon: Icon, label, value, detail }) {
  return <Card hover={false} contentClassName="p-4">
    <div className="flex items-center justify-between"><p className="text-[11px] uppercase tracking-[0.22em] text-zinc-500">{label}</p><Icon size={16} className="text-zinc-500" /></div>
    <p className="mt-3 text-base font-semibold text-white">{value}</p>
    {detail && <p className="mt-2 text-sm text-zinc-400">{detail}</p>}
  </Card>;
}
