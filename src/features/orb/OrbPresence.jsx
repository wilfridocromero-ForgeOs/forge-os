import OrbSphere from "./OrbSphere";
import { PRESENCE } from "./orbPresenceState";

// Compact identity strip shown during a conversation. Not a live region:
// screen-reader announcements are handled once per turn by the page.
export default function OrbPresence({ state = "idle" }) {
  const view = PRESENCE[state] || PRESENCE.idle;
  return <div className={`orb-presence is-${PRESENCE[state] ? state : "idle"}`}>
    <OrbSphere size={28} state={view.sphere} />
    <div className="orb-presence-text"><strong>Orb</strong><span>{view.label}</span></div>
  </div>;
}
