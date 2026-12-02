import { useState, type ReactNode } from "react";

import type { Fix } from "../connectionHelp";

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn small" onClick={() => {
      void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); });
    }}>{done ? "Copied" : "Copy"}</button>
  );
}

/** What went wrong and how to fix it, for one failed or warning stage. Failures open by default. */
/** `action`: a button that applies the fix in place, for people allowed to (e.g. allow a port). */
export function FixPanel({ fix, tone, open = tone === "critical", action }:
  { fix: Fix; tone: "critical" | "warning"; open?: boolean; action?: ReactNode }) {
  return (
    <details className="fix" data-tone={tone} open={open}>
      <summary>{fix.title}</summary>
      <div className="fix-body">
        {fix.causes.length > 0 && (
          <>
            <p className="fix-label">{fix.causes.length > 1 ? "Likely causes" : "Why"}</p>
            <ul className="fix-causes">{fix.causes.map((c) => <li key={c}>{c}</li>)}</ul>
          </>
        )}
        <p className="fix-label">How to fix it</p>
        <ol className="fix-steps">
          {fix.steps.map((s) => (
            <li key={s.text}>
              {s.text}
              {s.code && (
                <div className="fix-code">
                  <pre className="mono">{s.code}</pre>
                  <CopyButton text={s.code} />
                </div>
              )}
            </li>
          ))}
        </ol>
        {action && <div className="fix-action">{action}</div>}
      </div>
    </details>
  );
}
