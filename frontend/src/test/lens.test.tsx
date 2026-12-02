import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppRoutes } from "../App";
import type { Connection, ConnectionStatus, Me, TestResult } from "../lens/types";

const WS = "11111111-1111-1111-1111-111111111111";

const me: Me = {
  user: { id: "u1", email: "asha@example.com", display_name: "Asha", email_verified: true },
  memberships: [{ workspace_id: WS, name: "Asha's workspace", slug: "asha", role: "owner" }],
  current_workspace_id: WS,
  csrf_token: "csrf",
};

function conn(overrides: Partial<Connection>): Connection {
  return {
    id: "c1", name: "shop-prod", engine: "postgres", environment: "prod", host: "db.example.com", port: 5432,
    database: "shop", username: "lens_ro", display_url: "postgresql://lens_ro@db.example.com:5432/shop",
    tls_mode: "verify-full", tags: ["ecommerce"], color: null, check_interval_s: 300, is_paused: false,
    is_demo: false, current_state: "healthy", health_score: 94, server_version: "PostgreSQL 17.5",
    capabilities: ["status_basic"], last_checked_at: new Date().toISOString(), last_state_change_at: null,
    created_at: "2026-11-20T00:00:00Z", sparkline: [40, 42, 41], ...overrides,
  };
}

type Route = { status?: number; body: unknown };

function stubApi(routes: Record<string, Route | ((body: unknown) => Route)>) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace("/api/v1", "").split("?")[0] ?? "";
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    const route = routes[`${method} ${path}`] ?? routes[path];
    if (!route) return new Response(JSON.stringify([]), { status: 200 });
    const r = typeof route === "function" ? route(body) : route;
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

const unauthorized: Route = { status: 401, body: { error: { code: "UNAUTHENTICATED", message: "Sign in to continue." } } };

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("Lens", () => {
  it("sends signed-out visitors to the login page", async () => {
    stubApi({ "/auth/me": unauthorized });
    renderAt("/lens");
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
  });

  it("explains when Lens is switched off on the server", async () => {
    stubApi({ "/auth/me": { status: 404, body: { detail: "Not Found" } } });
    renderAt("/lens");
    expect(await screen.findByRole("heading", { name: "Lens is not enabled" })).toBeInTheDocument();
  });

  it("logs in and shows the fleet, worst state first", async () => {
    let signedIn = false;
    stubApi({
      "/auth/me": () => (signedIn ? { body: me } : unauthorized),
      "POST /auth/login": () => {
        signedIn = true;
        return { body: me };
      },
      [`/workspaces/${WS}/connections`]: {
        body: [conn({}), conn({ id: "c2", name: "orders-legacy", current_state: "unreachable", health_score: null, sparkline: [] })],
      },
      [`/workspaces/${WS}/status/overview`]: {
        body: { total: 2, by_state: { healthy: 1, unreachable: 1 }, worst: [], egress_ips: ["203.0.113.5"] },
      },
    });
    const user = userEvent.setup();
    renderAt("/login?next=/lens");
    await user.type(await screen.findByLabelText("Email"), "asha@example.com");
    await user.type(screen.getByLabelText("Password"), "correct-horse-battery-1");
    await user.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByRole("heading", { name: "Databases" })).toBeInTheDocument();
    const board = await screen.findByRole("list", { name: "Databases, worst first" });
    const cards = within(board).getAllByRole("listitem");
    expect(within(cards[0]!).getByText("orders-legacy")).toBeInTheDocument();
    expect(within(cards[0]!).getByText("Unreachable")).toBeInTheDocument();
    expect(within(cards[1]!).getByText("Healthy")).toBeInTheDocument();
    expect(screen.getByText("203.0.113.5")).toBeInTheDocument();
    // the next step names the worst database
    expect(screen.getByText(/Start with/)).toHaveTextContent("Start with orders-legacy: unreachable");
  });

  it("opens a database's report in the drawer beside the board", async () => {
    const status: ConnectionStatus = {
      connection: conn({ id: "c2", name: "orders-legacy", current_state: "unreachable", health_score: null, sparkline: [] }),
      uptime_24h: 50,
      latest: {
        taken_at: new Date().toISOString(), state: "unreachable", reachable: false, latency_ms: null, error_code: "DNS",
        error_message: "Host name not found.", server_version: null, uptime_s: null, db_size_bytes: null,
        health_score: null, score_breakdown: [], metrics: {}, details: {}, unavailable: {},
      },
    };
    stubApi({
      "/auth/me": { body: me },
      [`/workspaces/${WS}/connections`]: {
        body: [conn({}), conn({ id: "c2", name: "orders-legacy", current_state: "unreachable", health_score: null, sparkline: [] })],
      },
      [`/workspaces/${WS}/status/overview`]: { body: { total: 2, by_state: { healthy: 1, unreachable: 1 }, worst: [], egress_ips: [] } },
      [`/workspaces/${WS}/connections/c2/status`]: { body: status },
      [`/workspaces/${WS}/connections/c2/uptime`]: { body: { window: "24h", uptime_pct: 50, checks: 2, bars: [] } },
    });
    const user = userEvent.setup();
    renderAt("/lens");
    await user.click(await screen.findByRole("link", { name: /orders-legacy, Unreachable/ }));
    const drawer = await screen.findByRole("complementary", { name: "orders-legacy" });
    expect(await within(drawer).findByRole("alert")).toHaveTextContent("Host name not found.");
    expect(within(drawer).getByRole("link", { name: /Open full report/ })).toHaveAttribute("href", "/lens/connections/c2");
    await user.click(within(drawer).getByRole("button", { name: "Close the report" }));
    expect(screen.queryByRole("complementary", { name: "orders-legacy" })).not.toBeInTheDocument();
  });

  it("walks the add-connection wizard: paste URL → details → test → save", async () => {
    const test: TestResult = {
      test_id: "t1", ok: true, server_version: "PostgreSQL 17.5", capabilities: ["status_basic"],
      privilege_findings: [{ privilege: "INSERT", object: "public.*", severity: "warning" }],
      grant_script: "CREATE ROLE lens_ro LOGIN;",
      stages: [
        { stage: "DNS", ok: true, ms: 3, message: "db.example.com → 93.184.216.34", code: null, warning: false },
        { stage: "NETWORK_POLICY", ok: true, ms: 0, message: "Public address", code: null, warning: false },
        { stage: "TCP", ok: true, ms: 20, message: "", code: null, warning: false },
        { stage: "PRIVILEGES", ok: false, ms: 5, message: "Role can write (INSERT).", code: "PRIV_WRITE_GRANTED", warning: true },
      ],
    };
    const calls = stubApi({
      "/auth/me": { body: me },
      "/meta/engines": { body: { engines: [{ engine: "postgres", label: "PostgreSQL", default_port: 5432, release: "v1", example: null, available: true, capabilities: [] }], egress_ips: [] } },
      [`/workspaces/${WS}`]: { body: { settings: { allow_insecure_connections: false } } },
      [`POST /workspaces/${WS}/connections/parse-url`]: {
        body: { engine: "postgres", host: "db.example.com", port: 5432, database: "shop", username: "lens_ro", options: {},
                tls_mode: "verify-full", has_password: true, display_url: "postgresql://lens_ro@db.example.com:5432/shop" },
      },
      [`POST /workspaces/${WS}/connections/test`]: { body: test },
      [`POST /workspaces/${WS}/connections`]: { status: 201, body: conn({ id: "new1" }) },
      [`/workspaces/${WS}/connections/new1/status`]: { body: { connection: conn({ id: "new1" }), latest: null, uptime_24h: null } },
    });
    const user = userEvent.setup();
    renderAt("/lens/connections/new");
    await user.type(await screen.findByLabelText("Connection URL"), "postgresql://lens_ro:s3cret@db.example.com:5432/shop");
    await user.click(screen.getByRole("button", { name: "Continue with URL" }));
    expect(await screen.findByLabelText("Host *")).toHaveValue("db.example.com");
    expect(screen.getByLabelText("Password")).toHaveValue("s3cret");
    await user.click(screen.getByRole("button", { name: "Next →" }));
    expect(screen.getByLabelText(/Verify full/)).toBeChecked();
    expect(screen.getByLabelText(/Disabled \(blocked/)).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Next →" }));
    await user.click(screen.getByRole("button", { name: /Test connection/ }));
    expect(await screen.findByText("Role can write (INSERT).")).toBeInTheDocument();
    expect(screen.getByText(/Show the SQL for a read-only role/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save connection" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.path === `/workspaces/${WS}/connections`)).toBe(true));
    const save = calls.find((c) => c.method === "POST" && c.path === `/workspaces/${WS}/connections`)!;
    expect(save.body).toMatchObject({ test_id: "t1", draft: { host: "db.example.com", secret: { password: "s3cret" } } });
    // The URL with the password was never sent anywhere except the parse call.
    expect(calls.filter((c) => JSON.stringify(c.body ?? "").includes("s3cret@")).map((c) => c.path))
      .toEqual([`/workspaces/${WS}/connections/parse-url`]);
  });

  it("explains a failed test and how to fix it, with the context of the connection", async () => {
    const failed: TestResult = {
      test_id: "t2", ok: false, server_version: null, capabilities: [], privilege_findings: [], grant_script: null,
      stages: [
        { stage: "DNS", ok: true, ms: 3, message: "ec2.example.com → 3.3.3.3", code: null, warning: false },
        { stage: "NETWORK_POLICY", ok: true, ms: 0, message: "Public address", code: null, warning: false },
        { stage: "TCP", ok: true, ms: 20, message: "", code: null, warning: false },
        { stage: "TLS", ok: false, ms: 0, message: "Verify CA needs the server's CA certificate.", code: "CONN_TLS_VERIFY_FAILED", warning: false },
      ],
    };
    stubApi({
      "/auth/me": { body: me },
      "/meta/engines": { body: { engines: [{ engine: "postgres", label: "PostgreSQL", default_port: 5432, release: "v1", example: null, available: true, capabilities: [] }], egress_ips: [] } },
      [`/workspaces/${WS}`]: { body: { settings: { allow_insecure_connections: false } } },
      [`POST /workspaces/${WS}/connections/parse-url`]: {
        body: { engine: "postgres", host: "ec2.example.com", port: 5432, database: "shop", username: "lens_ro", options: { sslmode: "verify-ca" },
                tls_mode: "verify-ca", has_password: false, display_url: "postgresql://lens_ro@ec2.example.com:5432/shop" },
      },
      [`POST /workspaces/${WS}/connections/test`]: { body: failed },
    });
    const user = userEvent.setup();
    renderAt("/lens/connections/new");
    await user.type(await screen.findByLabelText("Connection URL"), "postgresql://lens_ro@ec2.example.com:5432/shop?sslmode=verify-ca");
    await user.click(screen.getByRole("button", { name: "Continue with URL" }));
    await user.click(await screen.findByRole("button", { name: "Next →" }));
    // Before testing: the TLS step warns that Verify CA needs a certificate and explains the choices.
    expect(screen.getByText(/Verify CA needs the server's CA certificate for PostgreSQL/)).toBeInTheDocument();
    expect(screen.getByText(/Your own server \(an EC2 instance/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next →" }));
    await user.click(screen.getByRole("button", { name: /Test connection/ }));
    const fix = await screen.findByText("Verify CA needs the server's certificate");
    const panel = fix.closest("details")!;
    expect(panel).toHaveAttribute("open");
    expect(within(panel).getByText(/SHOW ssl_cert_file/)).toBeInTheDocument();
    expect(within(panel).getByText(/choose Require/)).toBeInTheDocument();
  });

  it("lets an admin allow a blocked port from the failed test and re-tests", async () => {
    let ports: number[] = [];
    const stage = (ok: boolean) => ({
      test_id: "t3", ok, server_version: null, capabilities: [], privilege_findings: [], grant_script: null,
      stages: ok
        ? [{ stage: "NETWORK_POLICY", ok: true, ms: 0, message: "Private network allowed by policy", code: null, warning: false }]
        : [{ stage: "NETWORK_POLICY", ok: false, ms: 0, message: "Port 5433 is not allowed in this workspace.", code: "CONN_PORT_NOT_ALLOWED", warning: false }],
    });
    const calls = stubApi({
      "/auth/me": { body: me },
      "/meta/engines": { body: { engines: [{ engine: "postgres", label: "PostgreSQL", default_port: 5432, release: "v1", example: null, available: true, capabilities: [] }], egress_ips: [] } },
      [`/workspaces/${WS}`]: () => ({ body: { id: WS, settings: { allow_insecure_connections: true, allowed_ports: ports, egress_allowlist: [] } } }),
      [`PATCH /workspaces/${WS}`]: (body) => {
        ports = (body as { settings: { allowed_ports: number[] } }).settings.allowed_ports;
        return { body: { id: WS, settings: { allow_insecure_connections: true, allowed_ports: ports, egress_allowlist: [] } } };
      },
      [`POST /workspaces/${WS}/connections/parse-url`]: {
        body: { engine: "postgres", host: "localhost", port: 5433, database: "pickandgo", username: "postgres", options: { sslmode: "disable" },
                tls_mode: "disable", has_password: false, display_url: "postgresql://postgres@localhost:5433/pickandgo" },
      },
      [`POST /workspaces/${WS}/connections/test`]: () => ({ body: stage(ports.includes(5433)) }),
    });
    const user = userEvent.setup();
    renderAt("/lens/connections/new");
    await user.type(await screen.findByLabelText("Connection URL"), "postgresql://postgres@localhost:5433/pickandgo?sslmode=disable");
    await user.click(screen.getByRole("button", { name: "Continue with URL" }));
    await user.click(await screen.findByRole("button", { name: "Next →" }));
    await user.click(screen.getByRole("button", { name: "Next →" }));
    await user.click(screen.getByRole("button", { name: /Test connection/ }));
    await user.click(await screen.findByRole("button", { name: "Allow port 5433 in this workspace and re-test" }));
    expect(await screen.findByText(/Ready to save/)).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ settings: { allow_insecure_connections: true, allowed_ports: [5433], egress_allowlist: [] } });
  });

  it("lets an owner allow unencrypted connections for a local database, then starts it on Disabled", async () => {
    let insecure = false;
    const calls = stubApi({
      "/auth/me": { body: me },
      "/meta/engines": { body: { engines: [{ engine: "postgres", label: "PostgreSQL", default_port: 5432, release: "v1", example: null, available: true, capabilities: [] }], egress_ips: [] } },
      [`/workspaces/${WS}`]: () => ({ body: { id: WS, settings: { allow_insecure_connections: insecure, allowed_ports: [], egress_allowlist: [] } } }),
      [`PATCH /workspaces/${WS}`]: (body) => {
        insecure = (body as { settings: { allow_insecure_connections: boolean } }).settings.allow_insecure_connections;
        return { body: { id: WS, settings: { allow_insecure_connections: insecure, allowed_ports: [], egress_allowlist: [] } } };
      },
      [`POST /workspaces/${WS}/connections/parse-url`]: {
        body: { engine: "postgres", host: "localhost", port: 5432, database: "rideops", username: "postgres", options: {},
                tls_mode: "require", has_password: false, display_url: "postgresql://postgres@localhost:5432/rideops" },
      },
    });
    const user = userEvent.setup();
    renderAt("/lens/connections/new");
    await user.type(await screen.findByLabelText("Connection URL"), "postgresql://postgres@localhost:5432/rideops");
    await user.click(screen.getByRole("button", { name: "Continue with URL" }));
    await user.click(await screen.findByRole("button", { name: "Next →" }));
    expect(screen.getByText(/usually have TLS off, so Require will fail/)).toBeInTheDocument();
    await user.click(screen.getByLabelText(/Allow unencrypted connections in this workspace/));
    await waitFor(() => expect(screen.getByLabelText(/^Disabled/)).toBeEnabled());
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.body).toEqual({ settings: { allow_insecure_connections: true, allowed_ports: [], egress_allowlist: [] } });
    // Back to details and forward again: a local host with no sslmode in its URL now starts on Disabled.
    await user.click(screen.getByRole("button", { name: "← Back" }));
    await user.click(screen.getByRole("button", { name: "Next →" }));
    expect(screen.getByLabelText(/^Disabled/)).toBeChecked();
  });

  it("shows a connection's state, prod banner and score breakdown", async () => {
    const status: ConnectionStatus = {
      connection: conn({}),
      uptime_24h: 99.9,
      latest: {
        taken_at: new Date().toISOString(), state: "healthy", reachable: true, latency_ms: 42, error_code: null,
        error_message: null, server_version: "PostgreSQL 17.5", uptime_s: 3600, db_size_bytes: 5 * 1024 ** 3,
        health_score: 94, score_breakdown: [{ component: "long_queries", points: 5, reason: "1 queries running > 5 min" }],
        metrics: { "connections.total": 23, "connections.max": 100, "connections.used_pct": 23, "cache.hit_ratio": 0.994 },
        details: { long_running: [] }, unavailable: { "queries.long_running.text": "needs pg_monitor role" },
      },
    };
    stubApi({
      "/auth/me": { body: me },
      [`/workspaces/${WS}/connections/c1/status`]: { body: status },
      [`/workspaces/${WS}/connections/c1/uptime`]: { body: { window: "24h", uptime_pct: 99.9, checks: 288, bars: [] } },
      [`/workspaces/${WS}/connections/c1/status/history`]: { body: [] },
    });
    renderAt("/lens/connections/c1");
    expect(await screen.findByRole("heading", { name: /shop-prod/ })).toBeInTheDocument();
    expect(screen.getByText(/Production database: Lens reads only, never writes/)).toBeInTheDocument();
    expect(screen.getByText("1 queries running > 5 min")).toBeInTheDocument();
    expect(screen.getByText("23 / 100")).toBeInTheDocument();
    expect(screen.getByText("5.0 GB")).toBeInTheDocument();
    expect(screen.getByText(/needs pg_monitor role/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument(); // owner
  });
});
