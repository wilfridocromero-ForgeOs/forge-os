import { useId, useState } from "react";
import { Check, ChevronDown, LoaderCircle, PencilLine, X } from "lucide-react";

import { PROPOSAL_STATUS, SETTLED_STATUSES } from "./orbProposalModel";

export function OrbDisclosure({ label, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();
  return <div className={`orb-proposal-disclosure${open ? " is-open" : ""}`}>
    <button type="button" className="orb-proposal-disclosure-toggle" aria-expanded={open} aria-controls={contentId} onClick={() => setOpen((value) => !value)}>
      <ChevronDown size={15} aria-hidden="true" />{label}
    </button>
    {open ? <div id={contentId} className="orb-proposal-disclosure-body">{children}</div> : null}
  </div>;
}

export function ProposalFacts({ items }) {
  const visible = items.filter((item) => item && item.value !== null && item.value !== undefined && item.value !== "");
  if (!visible.length) return null;
  return <dl className="orb-proposal-facts">{visible.map((item) => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>;
}

export default function OrbProposalCard({
  ariaLabel,
  kind,
  status,
  title,
  summary = null,
  affects = [],
  change = null,
  consideration = null,
  details = null,
  detailsLabel = "Ver evidencia",
  result = null,
  approveDisabledReason = null,
  defaultDetailsOpen = false,
  approveLabel,
  discardLabel,
  requestChangesLabel,
  onApprove,
  onDiscard,
  onRequestChanges,
}) {
  const reasonId = useId();
  const { label, Icon } = PROPOSAL_STATUS[status] || PROPOSAL_STATUS.proposed;
  const settled = SETTLED_STATUSES.has(status);
  const busy = status === "processing" || status === "discarding";
  const actionable = status === "pending" || status === "stale" || busy;
  const body = <>
    {summary ? <p className="orb-proposal-summary">{summary}</p> : null}
    <ProposalFacts items={affects} />
    {change ? <div className="orb-proposal-change">{change}</div> : null}
  </>;

  return <section className={`orb-proposal is-${status}`} aria-label={ariaLabel} aria-busy={busy}>
    <header className="orb-proposal-header">
      <span className="orb-proposal-kind">{kind}</span>
      <span className="orb-proposal-status" role="status"><Icon size={13} aria-hidden="true" className={busy ? "orb-spin" : undefined} />{label}</span>
    </header>
    <h3 className="orb-proposal-title">{title}</h3>
    {settled ? <>
      {result ? <div className="orb-proposal-result">{result}</div> : null}
      <OrbDisclosure label="Ver detalle" defaultOpen={defaultDetailsOpen}>{body}{consideration ? <p className="orb-proposal-consideration">{consideration}</p> : null}{details}</OrbDisclosure>
    </> : <>
      {body}
      {consideration ? <p className="orb-proposal-consideration">{consideration}</p> : null}
      {details ? <OrbDisclosure label={detailsLabel} defaultOpen={defaultDetailsOpen}>{details}</OrbDisclosure> : null}
    </>}
    {actionable ? <footer className="orb-proposal-actions">
      {approveDisabledReason ? <p id={reasonId} className="orb-proposal-blocked">{approveDisabledReason}</p> : null}
      {/* Starts a conversational revision; never edits the prepared proposal. */}
      {onRequestChanges ? <button type="button" className="orb-proposal-request" disabled={busy} aria-label={requestChangesLabel} onClick={onRequestChanges}>
        <PencilLine size={16} aria-hidden="true" /> Pedir cambios
      </button> : null}
      <button type="button" className="orb-proposal-discard" disabled={busy} aria-label={discardLabel} onClick={onDiscard}>
        {status === "discarding" ? <LoaderCircle className="orb-spin" size={16} aria-hidden="true" /> : <X size={16} aria-hidden="true" />} Descartar
      </button>
      <button type="button" className="orb-proposal-approve" disabled={busy || Boolean(approveDisabledReason)} aria-label={approveLabel} aria-describedby={approveDisabledReason ? reasonId : undefined} onClick={onApprove}>
        {status === "processing" ? <LoaderCircle className="orb-spin" size={16} aria-hidden="true" /> : <Check size={16} aria-hidden="true" />} Aprobar
      </button>
    </footer> : null}
  </section>;
}
