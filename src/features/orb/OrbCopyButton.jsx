import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

import { orbMarkdownToPlainText } from "./orbMarkdownParser";

const FEEDBACK = { copied: "Copiado", failed: "No se pudo copiar" };

// Copies the readable text of one Orb answer. It receives only the message
// content, so proposals, evidence, errors and ids can never be included.
export default function OrbCopyButton({ content }) {
  const [status, setStatus] = useState("idle");
  const timer = useRef(null);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(orbMarkdownToPlainText(content));
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setStatus("idle"), 1600);
  }

  return <div className={`orb-message-actions is-${status}`}>
    <button type="button" className="orb-copy-button" onClick={copy} aria-label="Copiar respuesta de Orb">
      {status === "copied" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
    </button>
    <span className="orb-copy-feedback" aria-live="polite">{FEEDBACK[status] || ""}</span>
  </div>;
}
