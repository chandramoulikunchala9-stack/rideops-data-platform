import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { query } from "../../api/client";
import { useApi } from "../../api/useApi";
import { AsyncView } from "../../components/AsyncView";
import { Card } from "../../components/Card";
import { EngineLogo } from "../../components/EngineLogo";
import { Icon } from "../../components/Icon";
import { useLens } from "../LensContext";
import { ConnectBar } from "../components/ConnectBar";
import { ConnectionDrawer } from "../components/ConnectionDrawer";
import { DbCard } from "../components/DbCard";
import { Sparkline } from "../components/Sparkline";
import { StateBadge } from "../components/StateBadge";
import { ENGINE_LABEL, ENV_LABEL, STATE_META, STATE_ORDER, formatSince, timeAgo } from "../status";
import type { Connection, ConnState, FleetOverview } from "../types";

const POLL_MS = 30_000;
type View = "board" | "list";

/** Re-fetch every `ms` while the tab is visible (status pages stay live without a refresh button). */
// eslint-disable-next-line react-refresh/only-export-components
export function usePolling(reload: () => void, ms: number) {
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, ms);
    return () => window.clearInterval(id);
  }, [reload, ms]);
}

function readView(): View {
  try {
    return localStorage.getItem("lens-fleet-view") === "list" ? "list" : "board";
  } catch {
    return "board";
  }
}

function Onboarding({ connections }: { connections: Connection[] }) {
  const { me, can } = useLens();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem("lens-onboarding-dismissed") === "1";
    } catch {
      return false;
    }
  });
  const demo = connections.find((c) => c.is_demo);
  const own = connections.some((c) => !c.is_demo);
  const demoSeen = (() => {
    try {
      return localStorage.getItem("lens-demo-explored") === "1";
    } catch {
      return false;
    }
  })();
  const steps = [
    { done: true, label: "Create account" },
    { done: Boolean(me?.user.email_verified), label: "Verify your email (needed before adding connections)" },
    ...(demo ? [{ done: demoSeen, label: "Explore the demo warehouse", to: `/lens?open=${demo.id}` }] : []),
    { done: own, label: "Connect your own database", to: can("editor") ? "/lens/connections/new" : undefined },
  ];
  const complete = steps.filter((s) => s.done).length;
  if (dismissed || complete === steps.length) return null;
  return (
    <Card title="Getting started" subtitle={`${complete} / ${steps.length} complete`}
          actions={<button className="btn small" type="button" onClick={() => {
            setDismissed(true);
            try { localStorage.setItem("lens-onboarding-dismissed", "1"); } catch { /* ignore */ }
          }}>Dismiss</button>}>
      <ul className="checklist">
        {steps.map((s) => (
          <li key={s.label} data-done={s.done}>
            <span className="checklist-mark" aria-hidden="true">{s.done ? <Icon name="check" size={14} /> : null}</span>
            <span className="sr-only">{s.done ? "Done: " : "To do: "}</span>{s.label}
            {!s.done && s.to && <> · <Link to={s.to}>Start</Link></>}
            {s.done && s.to && <> · <Link to={s.to}>Open</Link></>}
          </li>
        ))}
      </ul>
      <p className="notice"><span>Tip: use a <strong>read-only</strong> database user. The wizard shows the exact SQL to create one.</span></p>
    </Card>
  );
}

/** The one thing to do next, written beside the board: the worst database, or a calm all-clear. */
function NextStep({ rows }: { rows: Connection[] }) {
  const worst = rows.find((c) => STATE_META[c.current_state]?.tone === "critical");
  const degraded = rows.find((c) => STATE_META[c.current_state]?.tone === "warning");
  const pick = worst ?? degraded;
  if (!pick) {
    return rows.length > 0
      ? <p className="next-step is-calm"><Icon name="check" size={16} /> All {rows.length} databases are healthy.</p>
      : null;
  }
  const since = formatSince(pick.last_state_change_at);
  return (
    <p className="next-step">
      <svg className="pen-arrow" viewBox="0 0 26 22" aria-hidden="true"><path d="M2 11c7-1 14-1 21 0M23 11l-6-6M23 11l-6 6" /></svg>
      <span>
        Start with <Link to={`?open=${pick.id}`}>{pick.name}</Link>: {STATE_META[pick.current_state].label.toLowerCase()}
        {since ? ` for ${since}` : ""}{pick.environment === "prod" ? ", in production" : ""}.
        {" "}{worst ? "Open it to see where the check stopped, then re-test." : "Open it to see which figure slipped."}
      </span>
    </p>
  );
}

export function FleetPage() {
  const { workspace, can } = useLens();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const ws = workspace?.workspace_id;
  const [state, setState] = useState("");
  const [env, setEnv] = useState("");
  const [search, setSearch] = useState("");
  const [view, setView] = useState<View>(readView);
  const list = useApi<Connection[]>(ws ? `/workspaces/${ws}/connections${query({ state, env })}` : null);
  const overview = useApi<FleetOverview>(ws ? `/workspaces/${ws}/status/overview` : null);
  usePolling(list.reload, POLL_MS);
  usePolling(overview.reload, POLL_MS);
  const openId = params.get("open");
  const close = useCallback(() => {
    const next = new URLSearchParams(params);
    next.delete("open");
    setParams(next);
  }, [params, setParams]);

  useEffect(() => {
    try { localStorage.setItem("lens-fleet-view", view); } catch { /* ignore */ }
  }, [view]);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return [...(list.data ?? [])]
      .filter((c) => !term || c.name.toLowerCase().includes(term) || c.tags.some((t) => t.includes(term)))
      .sort((a, b) => STATE_ORDER.indexOf(a.current_state) - STATE_ORDER.indexOf(b.current_state)
        || (a.health_score ?? 0) - (b.health_score ?? 0) || a.name.localeCompare(b.name));
  }, [list.data, search]);

  const counts = overview.data?.by_state ?? {};
  const down = (counts.down ?? 0) + (counts.unreachable ?? 0) + (counts.auth_failed ?? 0) + (counts.tls_error ?? 0);
  const summary = [
    { label: "healthy", n: counts.healthy ?? 0, tone: "good", icon: "check" },
    { label: "degraded", n: counts.degraded ?? 0, tone: "warning", icon: "warning" },
    { label: "down or failing", n: down, tone: "critical", icon: "x" },
    { label: "paused or unknown", n: (counts.paused ?? 0) + (counts.unknown ?? 0), tone: "neutral", icon: "clock" },
  ] as const;

  return (
    <div className={`fleet-layout${openId ? " has-drawer" : ""}`}>
      <div className="fleet-main">
        <header className="page-header">
          <div>
            <h1>Databases</h1>
            <p className="fleet-summary" aria-label="Databases by state">
              {summary.map((s) => (
                <span key={s.label} className="fleet-summary-item" data-tone={s.n ? s.tone : "none"}>
                  <span className="state-ic"><Icon name={s.icon} size={11} /></span><b>{s.n}</b> {s.label}
                </span>
              ))}
            </p>
          </div>
          <div className="toolbar">
            <div className="segmented" role="group" aria-label="View">
              <button type="button" aria-pressed={view === "board"} onClick={() => setView("board")}>Board</button>
              <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>List</button>
            </div>
            {can("editor") && <Link className={`btn${list.data?.length === 0 ? "" : " primary"}`} to="/lens/connections/new"><Icon name="plus" size={16} /> Add connection</Link>}
          </div>
        </header>

        {list.data && <NextStep rows={rows} />}
        {list.data && <Onboarding connections={list.data} />}

        <div className="filters filters--inline" role="group" aria-label="Filters">
          <div className="field">
            <label htmlFor="f-state">State</label>
            <select id="f-state" value={state} onChange={(e) => setState(e.target.value)}>
              <option value="">All states</option>
              {STATE_ORDER.map((s) => <option key={s} value={s}>{STATE_META[s].label}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="f-env">Environment</label>
            <select id="f-env" value={env} onChange={(e) => setEnv(e.target.value)}>
              <option value="">All environments</option>
              {Object.entries(ENV_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="f-search">Name or tag</label>
            <input id="f-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>

        <AsyncView state={list} isEmpty={(d) => d.length === 0} empty={
          <div className="empty">
            <h3>Connect your first database</h3>
            <p>Paste a connection URL. Lens tests it stage by stage, read-only, before it saves anything.</p>
            {can("editor")
              ? <ConnectBar id="fleet-connect-url" />
              : <p className="muted">Ask a workspace editor to add one.</p>}
          </div>
        }>
          {() => view === "board" ? (
            <ul className="board" aria-label="Databases, worst first">
              {rows.map((c, i) => <DbCard key={c.id} c={c} index={i} open={openId === c.id} />)}
            </ul>
          ) : (
            <div className="table-wrap sheet">
              <table className="clickable">
                <thead>
                  <tr>
                    <th scope="col">Status</th><th scope="col">In state for</th><th scope="col">Name</th><th scope="col">Engine</th>
                    <th scope="col">Env</th><th scope="col" className="num">Score</th>
                    <th scope="col">Latency</th><th scope="col">Last check</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => (
                    <tr key={c.id} onClick={() => navigate(`?open=${c.id}`)} className={openId === c.id ? "selected" : undefined}>
                      <td><StateBadge state={c.current_state as ConnState} /></td>
                      <td className="nowrap" title={c.last_state_change_at ?? undefined}>{formatSince(c.last_state_change_at) ?? "–"}</td>
                      <td>
                        <Link to={`?open=${c.id}`} onClick={(e) => e.stopPropagation()}>{c.name}</Link>
                        {c.tags.length > 0 && <div className="tags">{c.tags.map((t) => <span key={t} className="tag">{t}</span>)}</div>}
                      </td>
                      <td><span className="engine-cell"><EngineLogo engine={c.engine} size={16} />{c.server_version ?? ENGINE_LABEL[c.engine] ?? c.engine}</span></td>
                      <td><span className="env-chip" data-env={c.environment}>{ENV_LABEL[c.environment] ?? c.environment}</span></td>
                      <td className="num">{c.health_score ?? "–"}</td>
                      <td>
                        <span className="latency-cell">
                          <Sparkline values={c.sparkline} label={`${c.name} latency trend`} />
                          <span className="num">{c.sparkline.at(-1) != null ? `${c.sparkline.at(-1)} ms` : "–"}</span>
                        </span>
                      </td>
                      <td title={c.last_checked_at ?? undefined}>{c.is_paused ? "paused" : timeAgo(c.last_checked_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AsyncView>
        {overview.data && overview.data.egress_ips.length > 0 && (
          <p className="table-note">Allowlist Lens on your database firewall: <code>{overview.data.egress_ips.join(", ")}</code></p>
        )}
      </div>
      {openId && <ConnectionDrawer id={openId} onClose={close} />}
      {openId && <button type="button" className="drawer-scrim" aria-label="Close the report" tabIndex={-1} onClick={close} />}
    </div>
  );
}
