import { useEffect } from "react";

const RESIZES_CONTENT = "interactive-widget=resizes-content";

// Chrome Android otherwise keeps the layout viewport when the keyboard opens,
// so 100dvh does not shrink and the composer can end up behind the keyboard.
// Only the content attribute changes; every other viewport key is preserved.
export function withResizesContent(content) {
  const parts = String(content || "").split(",").map((part) => part.trim()).filter(Boolean)
    .filter((part) => !/^interactive-widget\s*=/i.test(part));
  return [...parts, RESIZES_CONTENT].join(", ");
}

// Scoped to the Orb page: applied while it is mounted, and the exact original
// value is restored on unmount so other routes keep the global behaviour.
export function useOrbKeyboardResize(enabled) {
  useEffect(() => {
    if (!enabled || typeof document === "undefined") return undefined;
    const meta = document.querySelector('meta[name="viewport"]');
    if (!meta) return undefined;
    const original = meta.getAttribute("content");
    meta.setAttribute("content", withResizesContent(original));
    return () => {
      if (original === null) meta.removeAttribute("content");
      else meta.setAttribute("content", original);
    };
  }, [enabled]);
}
