import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";

import { api, ApiError, uploadFile } from "../../api/client";
import { useApi } from "../../api/useApi";
import { Card } from "../../components/Card";
import { EngineLogo } from "../../components/EngineLogo";
import { Icon } from "../../components/Icon";
import { FixPanel } from "../components/FixPanel";
import { fixFor, isLocalHost, TLS_GUIDE, type HelpContext } from "../connectionHelp";
import { useLens } from "../LensContext";
import { engineLabel } from "../status";
import type { Connection, EngineInfo, ParsedUrl, TestResult, Workspace, WorkspaceSettings } from "../types";

// Add connection wizard: 1 Engine → 2 Details → 3 Security & network → 4 Test & save.
// The password stays in component state only; it is sent to the API for the test and the save,
// never shown again, and never put back into a URL.

// The landing page's "Test and connect" leaves the visitor's URL in this tab's session storage.
// It is read once to fill the URL field and removed on mount; nothing is sent until the user continues.
const LANDING_URL_KEY = "lens:connect-url";
function readLandingUrl(): string {
  try {
    return sessionStorage.getItem(LANDING_URL_KEY) ?? "";
  } catch {
    return "";
  }
}

type Step = 1 | 2 | 3 | 4;
const STEPS = ["Engine", "Details", "Security & network", "Test & save"];

interface Form {
  engine: string;
  host: string;
  port: string;
  database: string;
  username: string;
  password: string;
  options: Record<string, string>;
  tls_mode: string;
  ca_cert_pem: string;
  name: string;
  environment: "prod" | "staging" | "dev";
  tags: string;
  check_interval_s: number;
}

const EMPTY: Form = {
  engine: "", host: "", port: "", database: "", username: "", password: "", options: {}, tls_mode: "require",
  ca_cert_pem: "", name: "", environment: "dev", tags: "", check_interval_s: 300,
};

const STAGE_LABEL: Record<string, string> = {
  DNS: "DNS", NETWORK_POLICY: "Network policy", TCP: "TCP", TLS: "TLS", AUTH: "Authentication",
  DB_SELECT: "Database", PRIVILEGES: "Privileges", CAPABILITIES: "Capabilities",
};
const ALL_STAGES = Object.keys(STAGE_LABEL);
// What each stage checks, shown before the test runs so nothing about it is a surprise.
const STAGE_PREVIEW: Record<string, string> = {
  DNS: "resolve the host name", NETWORK_POLICY: "confirm the address is allowed", TCP: "open a connection to the port",
  TLS: "negotiate encryption and check the certificate", AUTH: "sign in as your user", DB_SELECT: "open the database",
  PRIVILEGES: "check the role cannot write", CAPABILITIES: "list what this engine can report",
};
const STAGE_ICON = { good: "check", warning: "warning", critical: "x" } as const;

/** Why an engine tile cannot be picked: v1 engines need their driver installed on the server. */
function engineUnavailable(e: EngineInfo): string | null {
  if (e.available) return null;
  return e.release === "v1" ? "Driver not installed on this server" : "Planned";
}

function Stepper({ step }: { step: Step }) {
  return (
    <ol className="stepper" aria-label="Progress">
      {STEPS.map((label, i) => {
        const n = (i + 1) as Step;
        const state = n < step ? "done" : n === step ? "current" : "todo";
        return (
          <li key={label} data-state={state} aria-current={state === "current" ? "step" : undefined}>
            <span className="step-n">{state === "done" ? <Icon name="check" size={13} label="Done" /> : n}</span> {label}
          </li>
        );
      })}
    </ol>
  );
}

function draftBody(f: Form) {
  if (f.engine === "sqlite") return { engine: "sqlite", database: f.database };
  return {
    engine: f.engine,
    host: f.host.trim(),
    port: f.port ? Number(f.port) : undefined,
    database: f.database.trim() || undefined,
    username: f.username.trim() || undefined,
    options: f.options,
    tls_mode: f.tls_mode,
    secret: { password: f.password || undefined, ca_cert_pem: f.ca_cert_pem || undefined },
  };
}

/** The test's stages, then what went wrong and how to fix it for each failed or warning stage. */
export function StageList({ result, context = {}, actions = {} }:
  { result: TestResult; context?: HelpContext; actions?: Record<string, ReactNode> }) {
  const seen = new Set(result.stages.map((s) => s.stage));
  const fixes = result.stages.flatMap((s) => {
    if (s.ok && !s.warning) return [];
    const fix = fixFor(s.code, { ...context, message: s.message }, s.stage);
    return fix ? [{ key: s.stage, fix, code: s.code, tone: s.ok || s.warning ? "warning" as const : "critical" as const }] : [];
  });
  return (
    <>
    <ul className="stage-list" aria-live="polite">
      {result.stages.map((s) => {
        const tone = s.ok ? (s.warning ? "warning" : "good") : s.warning ? "warning" : "critical";
        return (
          <li key={s.stage} data-tone={tone}>
            <span className="stage-icon" aria-hidden="true"><Icon name={STAGE_ICON[tone]} size={15} /></span>
            <span className="stage-name">{STAGE_LABEL[s.stage] ?? s.stage}</span>
            <span className="stage-msg">{s.code && !s.ok ? <code>{s.code}</code> : null} {s.message}</span>
            <span className="stage-ms mono">{s.ms} ms</span>
          </li>
        );
      })}
      {ALL_STAGES.filter((s) => !seen.has(s)).map((s) => (
        <li key={s} data-tone="skipped"><span className="stage-icon" aria-hidden="true"><Icon name="clock" size={15} /></span>
          <span className="stage-name">{STAGE_LABEL[s]}</span><span className="stage-msg muted">not run</span><span /></li>
      ))}
    </ul>
    {fixes.length > 0 && (
      <div className="fix-list" aria-label="How to fix">
        {fixes.map((f) => <FixPanel key={f.key} fix={f.fix} tone={f.tone} action={f.code ? actions[f.code] : undefined} />)}
      </div>
    )}
    </>
  );
}

export function AddConnectionPage() {
  const { workspace, me, can } = useLens();
  const navigate = useNavigate();
  const ws = workspace?.workspace_id ?? "";
  const engines = useApi<{ engines: EngineInfo[]; egress_ips: string[] }>("/meta/engines");
  const settings = useApi<Workspace>(ws ? `/workspaces/${ws}` : null);
  const [step, setStep] = useState<Step>(1);
  const [form, setForm] = useState<Form>(EMPTY);
  const [url, setUrl] = useState(readLandingUrl);
  useEffect(() => {
    try {
      sessionStorage.removeItem(LANDING_URL_KEY);
    } catch {
      /* storage blocked: nothing was stored */
    }
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);
  const [forceReason, setForceReason] = useState("");
  const [tlsTouched, setTlsTouched] = useState(false);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => {
      const next = { ...f, [key]: value };
      // Production defaults to full certificate verification unless TLS was chosen by hand.
      if (key === "environment" && !tlsTouched && f.engine !== "sqlite") {
        next.tls_mode = value === "prod" ? "verify-full" : "require";
      }
      return next;
    });
    if (key !== "name" && key !== "environment" && key !== "tags" && key !== "check_interval_s") setTest(null);
  };

  async function parseUrl(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const parsed = await api.post<ParsedUrl>(`/workspaces/${ws}/connections/parse-url`, { url });
      const info = engines.data?.engines.find((e) => e.engine === parsed.engine);
      const missing = info ? engineUnavailable(info) : null;
      if (info && missing) {
        setError(info.release === "v1"
          ? `${info.label}: the driver is not installed on this server. Ask the server admin to install the engines extra.`
          : `${info.label} is not supported yet.`);
        return;
      }
      // A URL that names sslmode chose TLS on purpose; keep it when the environment changes.
      setTlsTouched(/[?&](sslmode|ssl|tls|encrypt)=/i.test(url));
      // The URL may contain the password: take it into the secret field, then forget the URL.
      const password = (() => {
        try {
          return decodeURIComponent(new URL(url.replace(/^[\w+]+:/, "http:")).password);
        } catch {
          return "";
        }
      })();
      setForm((f) => ({
        ...f, engine: parsed.engine, host: parsed.host, port: String(parsed.port), database: parsed.database ?? "",
        username: parsed.username ?? "", password: parsed.has_password ? password : f.password, options: parsed.options,
        tls_mode: parsed.tls_mode, name: f.name || parsed.database || parsed.host,
      }));
      setUrl("");
      setTest(null);
      setStep(2);
    } catch (err) {
      setError((err as ApiError).message);
    }
  }

  async function runTest() {
    setBusy(true);
    setError(null);
    try {
      setTest(await api.post<TestResult>(`/workspaces/${ws}/connections/test`, draftBody(form)));
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!test) return;
    setBusy(true);
    setError(null);
    try {
      const created = await api.post<Connection>(`/workspaces/${ws}/connections`, {
        test_id: test.test_id,
        draft: draftBody(form),
        name: form.name.trim(),
        environment: form.environment,
        tags: form.tags.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean),
        check_interval_s: form.check_interval_s,
        force_reason: !test.ok && forceReason ? forceReason : undefined,
      });
      navigate(`/lens/connections/${created.id}`);
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  if (!can("editor")) {
    return (
      <>
        <header className="page-header"><div><h1>Add connection</h1></div></header>
        <div className="state">
          <p>Your role ({workspace?.role}) can view connections but not add them. Ask a workspace admin for the editor role.</p>
          <Link to="/lens">Back to Databases</Link>
        </div>
      </>
    );
  }
  const insecureAllowed = settings.data?.settings?.allow_insecure_connections ?? false;
  const isFile = form.engine === "sqlite";
  const localHost = isLocalHost(form.host);

  // Owners can allow unencrypted connections from the TLS step, where the need comes up.
  // Workspace network policy, changed in place where a test runs into it. The API replaces the whole
  // settings object, so every field is sent. Returns whether the change was saved.
  async function updateSettings(change: Partial<WorkspaceSettings>): Promise<boolean> {
    const current = settings.data?.settings;
    if (!current) return false;
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/workspaces/${ws}`, { settings: { ...current, ...change } });
      settings.reload();
      return true;
    } catch (err) {
      setError((err as ApiError).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function allowInsecure(allow: boolean) {
    if (await updateSettings({ allow_insecure_connections: allow })) {
      if (!allow && form.tls_mode === "disable") set("tls_mode", "require");
    }
  }

  const port = Number(form.port) || engines.data?.engines.find((e) => e.engine === form.engine)?.default_port || 0;
  async function allowPortAndRetest() {
    const ports = settings.data?.settings.allowed_ports ?? [];
    if (await updateSettings({ allowed_ports: [...new Set([...ports, port])] })) await runTest();
  }

  async function allowInsecureAndUseDisabled() {
    if (await updateSettings({ allow_insecure_connections: true })) {
      setTlsTouched(true);
      set("tls_mode", "disable");
    }
  }

  // One-click fixes on the test result, for roles allowed to apply them (the API checks the role again).
  const testActions: Record<string, ReactNode> = {};
  if (can("admin") && port) {
    testActions.CONN_PORT_NOT_ALLOWED = (
      <button type="button" className="btn primary small" disabled={busy} onClick={() => void allowPortAndRetest()}>
        Allow port {port} in this workspace and re-test
      </button>
    );
  }
  if (can("owner") && !insecureAllowed && form.tls_mode === "disable") {
    testActions.CONN_TLS_REQUIRED = (
      <button type="button" className="btn primary small" disabled={busy} onClick={() => void allowInsecureAndUseDisabled()}>
        Allow unencrypted connections in this workspace
      </button>
    );
  }

  function toSecurityStep() {
    // A local database with no TLS choice in its URL most likely has TLS off: start on Disabled when allowed.
    if (!tlsTouched && localHost && insecureAllowed && form.tls_mode !== "disable") set("tls_mode", "disable");
    setStep(3);
  }
  const detailsValid = isFile ? Boolean(form.name.trim() && form.database)
    : form.engine && form.host.trim() && form.name.trim() && form.username.trim();

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const r = await uploadFile<{ upload_id: string; filename: string; bytes: number }>(`/workspaces/${ws}/uploads/sqlite`, file);
      setForm((f) => ({ ...f, database: r.upload_id, host: "upload", name: f.name || r.filename.replace(/\.(sqlite3?|db)$/i, "") }));
      setTest(null);
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="page-header">
        <div>
          <h1>Add connection</h1>
          <p>Lens connects read-only, encrypts the password at rest and never shows it again.</p>
        </div>
        <Link className="btn" to="/lens">Cancel</Link>
      </header>
      {me && !me.user.email_verified && (
        <p className="notice" role="note">Verify your email first: saving a connection needs a verified address. Check your inbox.</p>
      )}
      <Stepper step={step} />
      {error && <p className="form-error" role="alert">{error}</p>}

      {step === 1 && (
        <Card title="Paste a connection URL" subtitle="Fastest. Your password moves to a secure field and is never stored in the URL.">
          <form onSubmit={parseUrl} className="connect-bar">
            <Icon name="sources" size={20} className="connect-bar-icon" />
            <label className="sr-only" htmlFor="url">Connection URL</label>
            <input id="url" className="mono" value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off"
                   spellCheck={false} placeholder="postgresql://lens_ro@db.example.com:5432/shop?sslmode=verify-full" />
            <button className="btn primary" type="submit" disabled={!url.trim()}>Continue with URL <Icon name="arrow" size={16} /></button>
          </form>
          <p className="divider-text">or choose an engine</p>
          <div className="engine-grid">
            {(engines.data?.engines ?? []).map((e) => {
              const missing = engineUnavailable(e);
              return (
                <button key={e.engine} type="button" className="engine-tile" disabled={Boolean(missing)}
                        onClick={() => { setTlsTouched(false); setForm({ ...EMPTY, engine: e.engine, port: String(e.default_port ?? "") }); setStep(2); }}>
                  <span className="engine-tile-head"><EngineLogo engine={e.engine} size={20} /><strong>{e.label}</strong></span>
                  <span className="engine-note">{missing ?? (e.engine === "sqlite" ? "Upload a file" : "Connect by host or URL")}</span>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {step === 2 && (
        <Card title="Connection details" subtitle={engineLabel(form.engine)}>
          {isFile ? (
            <form className="form-grid" onSubmit={(e) => { e.preventDefault(); setStep(4); }}>
              <div className="field span-2">
                <label htmlFor="sqlite-file">SQLite file (.sqlite, .db, up to 200 MB)</label>
                <input id="sqlite-file" type="file" accept=".sqlite,.sqlite3,.db" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
                <p className="hint">{busy ? "Uploading…" : form.database ? "Uploaded. Lens opens it read-only." : "The file is stored for this workspace only."}</p>
              </div>
              <div className="field span-2"><label htmlFor="name">Display name *</label>
                <input id="name" value={form.name} onChange={(e) => set("name", e.target.value)} required maxLength={80} /></div>
              <div className="toolbar span-2">
                <button type="button" className="btn" onClick={() => setStep(1)}>← Back</button>
                <button type="submit" className="btn primary" disabled={!detailsValid || busy}>Next →</button>
              </div>
            </form>
          ) : (
          <form className="form-grid" onSubmit={(e) => { e.preventDefault(); toSecurityStep(); }}>
            <div className="field span-2">
              <label htmlFor="name">Display name *</label>
              <input id="name" value={form.name} onChange={(e) => set("name", e.target.value)} required maxLength={80} />
            </div>
            <fieldset className="field span-2">
              <legend>Environment</legend>
              <div className="segmented">
                {(["prod", "staging", "dev"] as const).map((env) => (
                  <label key={env}><input type="radio" name="env" checked={form.environment === env}
                                          onChange={() => set("environment", env)} />
                    {env === "prod" ? "Production" : env === "staging" ? "Staging" : "Development"}</label>
                ))}
              </div>
            </fieldset>
            <div className="field"><label htmlFor="host">Host *</label>
              <input id="host" value={form.host} onChange={(e) => set("host", e.target.value)} required autoComplete="off" /></div>
            <div className="field"><label htmlFor="port">Port</label>
              <input id="port" inputMode="numeric" value={form.port} onChange={(e) => set("port", e.target.value.replace(/\D/g, ""))} /></div>
            <div className="field"><label htmlFor="database">Database</label>
              <input id="database" value={form.database} onChange={(e) => set("database", e.target.value)} /></div>
            <div className="field"><label htmlFor="username">Username *</label>
              <input id="username" value={form.username} onChange={(e) => set("username", e.target.value)} required autoComplete="off" /></div>
            <div className="field span-2"><label htmlFor="password">Password</label>
              <input id="password" type="password" value={form.password} onChange={(e) => set("password", e.target.value)}
                     autoComplete="new-password" aria-describedby="password-hint" />
              <p id="password-hint" className="hint">Encrypted at rest, never shown again.</p></div>
            <div className="field"><label htmlFor="tags">Tags (comma-separated)</label>
              <input id="tags" value={form.tags} onChange={(e) => set("tags", e.target.value)} /></div>
            <div className="field"><label htmlFor="interval">Check every</label>
              <select id="interval" value={form.check_interval_s} onChange={(e) => set("check_interval_s", Number(e.target.value))}>
                <option value={60}>1 minute</option><option value={300}>5 minutes</option>
                <option value={900}>15 minutes</option><option value={3600}>60 minutes</option>
              </select></div>
            <p className="notice span-2">A read-only user is recommended. After the test, Lens shows the exact SQL to create one.</p>
            <div className="toolbar span-2">
              <button type="button" className="btn" onClick={() => setStep(1)}>← Back</button>
              <button type="submit" className="btn primary" disabled={!detailsValid}>Next →</button>
            </div>
          </form>
          )}
        </Card>
      )}

      {step === 3 && (
        <Card title="Security & network">
          <form className="stack" onSubmit={(e) => { e.preventDefault(); setStep(4); }}>
            <fieldset className="field">
              <legend>Encryption (TLS)</legend>
              {[
                ["require", "Require: encrypt, don't verify the certificate"],
                ["verify-ca", "Verify CA: encrypt and trust only a known CA"],
                ["verify-full", "Verify full: CA and host name (recommended for production)"],
                ["disable", insecureAllowed ? "Disabled (insecure)" : "Disabled (blocked by workspace policy)"],
              ].map(([mode = "", label]) => (
                <label key={mode} className="radio-row">
                  <input type="radio" name="tls" checked={form.tls_mode === mode} disabled={mode === "disable" && !insecureAllowed}
                         onChange={() => { setTlsTouched(true); set("tls_mode", mode); }} /> {label}
                </label>
              ))}
              {can("owner") ? (
                <label className="radio-row">
                  <input type="checkbox" checked={insecureAllowed} disabled={busy || !settings.data}
                         onChange={(e) => void allowInsecure(e.target.checked)} />
                  Allow unencrypted connections in this workspace (for databases on your own machine or private network)
                </label>
              ) : !insecureAllowed && localHost && (
                <p className="hint">To use Disabled, ask a workspace owner to allow unencrypted connections.</p>
              )}
              {localHost && form.tls_mode !== "disable" && (
                <p className="notice" role="note">
                  {form.host} is on this machine or a private network. Databases there, including the official Docker images,
                  usually have TLS off, so {form.tls_mode === "require" ? "Require" : "a Verify mode"} will fail. Choose Disabled unless you turned TLS on.
                </p>
              )}
              {form.tls_mode === "verify-ca" && !form.ca_cert_pem.trim() && !localHost && (
                <p className="notice" role="note">
                  {form.engine === "postgres"
                    ? "Verify CA needs the server's CA certificate for PostgreSQL. Paste or upload it below, or choose Verify full or Require."
                    : "Without a CA certificate below, Lens checks the server against public CAs only, so a self-signed certificate will fail."}
                </p>
              )}
              {form.engine === "mssql" && form.tls_mode.startsWith("verify") && (
                <p className="hint">SQL Server: Lens's driver encrypts but can't verify the certificate, so the Verify modes work like Require.</p>
              )}
              <details className="tls-guide">
                <summary>Not sure which to choose?</summary>
                <dl>
                  {TLS_GUIDE.map((g) => (
                    <div key={g.where}>
                      <dt>{g.where}</dt>
                      <dd><strong>{g.pick}.</strong> {g.why}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            </fieldset>
            <div className="field">
              <label htmlFor="ca">CA certificate ({form.tls_mode === "verify-ca" && form.engine === "postgres" ? "required for Verify CA" : "optional"}, PEM)</label>
              <p className="hint">The public certificate that signed the server's certificate (for a self-signed server, its own certificate). Never the private .key file.</p>
              <textarea id="ca" rows={4} className="mono" value={form.ca_cert_pem} onChange={(e) => set("ca_cert_pem", e.target.value)}
                        placeholder="-----BEGIN CERTIFICATE-----" />
              <input type="file" accept=".pem,.crt" aria-label="Upload CA certificate file"
                     onChange={(e) => { const file = e.target.files?.[0]; if (file) void file.text().then((t) => set("ca_cert_pem", t)); }} />
            </div>
            <div className="notice">
              <strong>How Lens reaches the database:</strong> directly over the internet.{" "}
              {engines.data?.egress_ips.length
                ? <>Allowlist these IPs in your firewall: <code>{engines.data.egress_ips.join(", ")}</code></>
                : "This server has no fixed egress IPs configured, so Lens connects from the public IP of the machine it runs on: allow that IP."}{" "}
              The database must have a public address, and its firewall (for AWS, the security group) must allow the port.{" "}
              SSH tunnels (v1.x) and the Lens agent (v2) are planned.
            </div>
            <div className="toolbar">
              <button type="button" className="btn" onClick={() => setStep(2)}>← Back</button>
              <button type="submit" className="btn primary">Next →</button>
            </div>
          </form>
        </Card>
      )}

      {step === 4 && (
        <Card title="Test & save" subtitle={isFile ? `${form.name} · uploaded SQLite file` : `${form.name} · ${form.host}${form.port ? `:${form.port}` : ""}${form.database ? `/${form.database}` : ""}`}>
          <div className="stack">
            {!test && (
              <div className="test-preview">
                <p>The test is read-only: Lens signs in, reads the catalog and writes nothing. It checks, in order:</p>
                {isFile ? (
                  <p className="hint">Open the uploaded file read-only, read its tables and views, and list what SQLite can report.</p>
                ) : (
                  <ol className="stage-preview">
                    {ALL_STAGES.map((st) => (
                      <li key={st}><span className="stage-name">{STAGE_LABEL[st]}</span> <span className="muted">{STAGE_PREVIEW[st]}</span></li>
                    ))}
                  </ol>
                )}
              </div>
            )}
            <div><button type="button" className="btn primary" onClick={runTest} disabled={busy}>
              {busy && !test ? "Testing…" : test ? "Re-run test" : "Test connection"}</button></div>
            {test && (
              <StageList result={test} context={{
                engine: form.engine, tlsMode: form.tls_mode, hasCa: Boolean(form.ca_cert_pem.trim()), host: form.host,
                port: form.port, username: form.username, database: form.database, egressIps: engines.data?.egress_ips,
              }} actions={testActions} />
            )}
            {test?.grant_script && (
              <details className="grant">
                <summary>This role can write. Show the SQL for a read-only role</summary>
                <pre className="mono">{test.grant_script}</pre>
                <button type="button" className="btn small" onClick={() => void navigator.clipboard?.writeText(test.grant_script ?? "")}>Copy</button>
              </details>
            )}
            {test && !test.ok && can("admin") && (
              <div className="field">
                <label htmlFor="force">Save anyway (admins only): reason, logged in the audit trail</label>
                <input id="force" value={forceReason} onChange={(e) => setForceReason(e.target.value)} maxLength={500} />
              </div>
            )}
            {test && (
              <p className="notice" role="status">
                {test.ok ? `Ready to save. Monitoring every ${form.check_interval_s / 60} min.` : "The test failed. Follow the fix above, go Back to change the details, then re-run the test."}
              </p>
            )}
            <div className="toolbar">
              <button type="button" className="btn" onClick={() => setStep(isFile ? 2 : 3)}>← Back</button>
              <button type="button" className="btn primary" onClick={save}
                      disabled={busy || !test || (!test.ok && !(can("admin") && forceReason.trim()))}>Save connection</button>
            </div>
          </div>
        </Card>
      )}
    </>
  );
}
