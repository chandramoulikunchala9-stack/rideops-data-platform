/** The Lens mark, shared with the landing page: a graphite tile with a highlighter-yellow lens. `inverse` is the
 *  white tile used on the ink sidebar and footer. Decorative: the word "Lens" always sits beside it. */
export function LensMark({ size = 26, inverse = false }: { size?: number; inverse?: boolean }) {
  return (
    <svg className={`lens-mark${inverse ? " lens-mark--inv" : ""}`} width={size} height={size} viewBox="0 0 24 24"
         aria-hidden="true" focusable="false">
      <rect width="24" height="24" rx="5" />
      <circle className="lens-mark-ring" cx="12" cy="12" r="6.2" />
      <circle className="lens-mark-dot" cx="12" cy="12" r="2.1" />
    </svg>
  );
}
