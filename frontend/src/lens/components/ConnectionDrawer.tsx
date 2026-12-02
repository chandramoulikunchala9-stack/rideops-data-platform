import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";

import { api } from "../../api/client";
import { useApi } from "../../api/useApi";
import { EngineLogo } from "../../components/EngineLogo";
import { Icon } from "../../components/Icon";
import { formatInt } from "../../lib/format";
import { useLens } from "../LensContext";
import { ENGINE_LABEL, ENV_LABEL, STATE_META, formatBytes, formatSince, timeAgo } from "../status";
import type { Catalog, ConnectionStatus, Insight, Uptime } from "../types";
import { fixFor } from "../connectionHelp";
import { UptimeBars } from "./UptimeBars";

// Where each failure stops the check (DNS, TCP, TLS, Sign-in); what to do comes from connectionHelp.
const FAIL_STAGE: Record<string, number> = {
  CONN_DNS_FAILED: 0, CONN_BLOCKED_NETWORK: 0, CONN_PORT_NOT_ALLOWED: 1, CONN_TIMEOUT: 1, CONN_REFUSED: 1,
  CONN_TLS_REQUIRED: 2, CONN_TLS_VERIFY_FAILED: 2, CONN_AUTH_FAILED: 3, CONN_DB_NOT_FOUND: 3, CONN_TOO_MANY: 3,
  CONN_DOWN: 3, CONN_ERROR: 3,
};
const STAGES = ["DNS", "TCP", "TLS", "Sign-in"];

function useOverlay() {
  const query = "(max-width: 1200px)";
  const [overlay, setOverlay] = useState(() => typeof window !== "undefined" && window.matchMedia?.(query).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setOverlay(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return Boolean(overlay);
}

/** The open database, beside the board: state first, then its figures, what is inside, what Lens
 *  noticed, and a line to ask it a question. Every section links to the full page. */
export function ConnectionDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { workspace, can } = useLens();
  const navigate = useNavigate();
  const ws = workspace?.workspace_id ?? "";
  const base = `/workspaces/${ws}/connections/${id}`;
  const status = useApi<ConnectionStatus>(ws ? `${base}/status` : null);
  const uptime = useApi<Uptime>(ws ? `${base}/uptime?window=24h` : null);
  const insights = useApi<Insight[]>(ws ? `${base}/insights` : null);
  const catalog = useApi<Catalog>(ws ? `${base}/catalog` : null);
  const [note, setNote] = useState<string | null>(null);
  const [sql, setSql] = useState("");
  const closeRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const overlay = useOverlay();
  const [retest, setRetest] = useState<string | null>(null);

  // Focus moves into the drawer and returns to the card that opened it; Escape closes. As an
  // overlay (narrow screens) it is a modal dialog, so Tab stays inside it.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { onClose(); return; }
      if (e.key !== "Tab" || !overlay || !drawerRef.current) return;
      const items = drawerRef.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input, select, textarea");
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [id, onClose, overlay]);

  const c = status.data?.connection;
  const latest = status.data?.latest ?? null;
  const meta = STATE_META[c?.current_state ?? "unknown"] ?? STATE_META.unknown;
  const since = formatSince(c?.last_state_change_at);
  const tables = [...(catalog.data?.tables ?? [])]
    .sort((a, b) => (b.total_bytes ?? 0) - (a.total_bytes ?? 0) || (b.row_estimate ?? 0) - (a.row_estimate ?? 0))
    .slice(0, 5);
  const firstTable = tables[0] ? `${tables[0].schema_name}.${tables[0].table_name}` : null;
  const findings = insights.data ?? [];
  const full = `/lens/connections/${id}`;
  const failing = meta.tone === "critical";
  const failStage = latest?.error_code ? FAIL_STAGE[latest.error_code] : undefined;
  const fix = latest?.error_code && c
    ? fixFor(latest.error_code, { engine: c.engine, tlsMode: c.tls_mode, host: c.host ?? undefined, port: c.port,
                                  username: c.username, database: c.database, message: latest.error_message ?? "" })
    : null;
  const recovery = failStage == null ? undefined : { stage: failStage };

  async function runRetest() {
    setRetest("Re-testing…");
    try {
      const r = await api.post<{ ok: boolean; stages: { stage: string; ok: boolean; message: string }[] }>(`${base}/test`);
      const bad = r.stages.find((s) => !s.ok);
      setRetest(r.ok ? "Re-test passed. The next check will confirm it." : `Still failing at ${bad?.stage ?? "a stage"}: ${bad?.message ?? ""}`);
      status.reload();
    } catch (e) {
      setRetest((e as Error).message);
    }
  }

  function ask(event: FormEvent) {
    event.preventDefault();
    const text = sql.trim() || (firstTable ? `SELECT * FROM ${firstTable} LIMIT 100;` : "");
    navigate(`${full}/query${text ? `?sql=${encodeURIComponent(text)}` : ""}`);
  }

  return (
    <aside ref={drawerRef} className="drawer" aria-labelledby="drawer-title"
           {...(overlay ? { role: "dialog", "aria-modal": true } : {})}>
      <div className="drawer-head">
        {c && <EngineLogo engine={c.engine} size={20} />}
        <h2 id="drawer-title" className="drawer-title">{c?.name ?? "Loading…"}</h2>
        <button ref={closeRef} type="button" className="drawer-close" onClick={onClose} aria-label="Close the report">
          <Icon name="x" size={18} />
        </button>
      </div>
      {c && (
        <>
          <p className="drawer-meta">
            {c.server_version ?? ENGINE_LABEL[c.engine] ?? c.engine} · {ENV_LABEL[c.environment] ?? c.environment}
            <span className="mono break-anywhere">{c.display_url}</span>
          </p>

          <section className="drawer-state" data-tone={meta.tone} aria-label="State">
            <p className="drawer-state-word"><span className="status-word">{meta.label}</span></p>
            <p className="drawer-state-since">
              {since ? `For ${since}` : "No state change yet"} · checked {timeAgo(c.last_checked_at)}
            </p>
            {latest?.error_message && <p className="drawer-state-error" role="alert">{latest.error_message}</p>}
            {failing && recovery && (
              <ol className="drawer-stages" aria-label="Where the check stopped">
                {STAGES.map((s, i) => (
                  <li key={s} data-state={i < recovery.stage ? "pass" : i === recovery.stage ? "fail" : "skip"}>
                    <span className="drawer-stage-box" aria-hidden="true">{i < recovery.stage ? <Icon name="check" size={12} /> : null}</span>
                    {s}<span className="sr-only">{i < recovery.stage ? ": passed" : i === recovery.stage ? ": failed" : ": not run"}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
          {failing && (
            <p className="drawer-fix">
              <svg className="pen-arrow" viewBox="0 0 22 26" aria-hidden="true"><path d="M12 24c-2-6-3-12-1-21M11 3 6 9M11 3l5 5" /></svg>
              <span>{fix?.summary ?? "open the full report and its runbook, fix the cause, then re-test"}</span>
            </p>
          )}

          <dl className="drawer-figs">
            <div><dt>Latency</dt><dd>{latest?.latency_ms != null ? `${latest.latency_ms} ms` : "none"}</dd></div>
            <div><dt>Score</dt><dd>{c.health_score ?? "–"}<small>/100</small></dd></div>
            <div><dt>Uptime, 24 h</dt><dd>{status.data?.uptime_24h != null ? `${status.data.uptime_24h}%` : "–"}</dd></div>
            <div><dt>Size</dt><dd>{latest?.db_size_bytes != null ? formatBytes(latest.db_size_bytes) : "–"}</dd></div>
          </dl>
          {uptime.data && <div className="drawer-uptime"><UptimeBars uptime={uptime.data} /></div>}

          {findings.length > 0 && (
            <section className="drawer-sec" aria-labelledby="drawer-insights">
              <h3 id="drawer-insights">Lens noticed<Link to={`${full}/insights`}>All {findings.length}</Link></h3>
              <ul className="drawer-list">
                {findings.slice(0, 3).map((f) => (
                  <li key={f.id}>
                    <span className="badge" data-tone={f.severity === "critical" ? "critical" : f.severity === "warning" ? "warning" : undefined}>
                      <Icon name={f.severity === "info" ? "activity" : "warning"} size={13} />{f.severity}
                    </span>
                    <span><span className="mono">{f.object_ref}</span> {f.title}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {tables.length > 0 && (
            <section className="drawer-sec" aria-labelledby="drawer-inside">
              <h3 id="drawer-inside">Inside<Link to={`${full}/schema`}>All {catalog.data?.tables.length} tables</Link></h3>
              <ul className="drawer-tables">
                {tables.map((t) => (
                  <li key={`${t.schema_name}.${t.table_name}`}>
                    <Link className="mono" to={`${full}/tables/${encodeURIComponent(t.schema_name)}/${encodeURIComponent(t.table_name)}`}>
                      {t.schema_name}.{t.table_name}
                    </Link>
                    <span className="num">{t.row_estimate != null ? `${formatInt(t.row_estimate)} rows` : "–"}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {can("editor") && !failing && (
            <section className="drawer-sec" aria-labelledby="drawer-ask">
              <h3 id="drawer-ask">Ask it<span className="muted">read-only</span></h3>
              <form className="connect-bar connect-bar--small" onSubmit={ask}>
                <label className="sr-only" htmlFor="drawer-sql">Query</label>
                <input id="drawer-sql" className="mono" value={sql} onChange={(e) => setSql(e.target.value)} autoComplete="off" spellCheck={false}
                       placeholder={firstTable ? `SELECT * FROM ${firstTable} LIMIT 100;` : "SELECT 1;"} />
                <button className="btn" type="submit">Open in console <Icon name="arrow" size={15} /></button>
              </form>
            </section>
          )}

          <div className="drawer-actions">
            {failing && can("editor") && (
              <button type="button" className="btn primary" onClick={() => void runRetest()}>
                <Icon name="refresh" size={15} /> Re-test now
              </button>
            )}
            <Link className={`btn${failing ? "" : " primary"}`} to={full}>Open full report <Icon name="arrow" size={15} /></Link>
            {can("editor") && !c.is_paused && !failing && (
              <button type="button" className="btn" onClick={() => void api.post(`${base}/status/check`)
                .then(() => setNote("Check queued. The result appears within a few seconds."))
                .catch((e: Error) => setNote(e.message))}>
                <Icon name="refresh" size={15} /> Check now
              </button>
            )}
          </div>
          {note && <p className="hint" role="status">{note}</p>}
          {retest && <p className="hint" role="status">{retest}</p>}
        </>
      )}
      {status.error && <p className="state error" role="alert">Could not load this database. {status.error.message}</p>}
    </aside>
  );
}
