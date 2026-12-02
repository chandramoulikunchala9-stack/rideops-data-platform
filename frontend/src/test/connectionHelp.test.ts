import { describe, expect, it } from "vitest";

import { fixFor, isLocalHost } from "../lens/connectionHelp";

describe("connection help", () => {
  it("recognises databases on this machine, in Docker or on a private network", () => {
    for (const h of ["localhost", "127.0.0.1", "::1", "[::1]", "host.docker.internal", "10.0.0.5", "172.31.4.9", "192.168.1.20"]) {
      expect(isLocalHost(h)).toBe(true);
    }
    for (const h of ["db.example.com", "3.91.20.4", "172.32.0.1", "", undefined]) {
      expect(isLocalHost(h)).toBe(false);
    }
  });

  it("tells a local database to use Disabled instead of asking for a CA certificate", () => {
    const fix = fixFor("CONN_TLS_VERIFY_FAILED", { engine: "postgres", host: "localhost", tlsMode: "verify-ca", hasCa: false });
    expect(fix?.title).toMatch(/TLS off/);
    expect(fix?.steps.some((s) => s.code?.includes("docker exec") && s.code.includes("SHOW ssl"))).toBe(true);
    expect(fix?.steps.some((s) => /choose Disabled/.test(s.text))).toBe(true);
    // A remote self-hosted server still gets the upload-the-certificate guidance.
    const remote = fixFor("CONN_TLS_VERIFY_FAILED", { engine: "postgres", host: "ec2.example.com", tlsMode: "verify-ca", hasCa: false });
    expect(remote?.title).toBe("Verify CA needs the server's certificate");
  });

  it("checks the port actually used, and Docker for a refused local connection", () => {
    const local = fixFor("CONN_REFUSED", { engine: "postgres", host: "localhost", port: "5433" });
    expect(local?.title).toBe("Nothing is listening on port 5433");
    expect(local?.steps.some((s) => s.code?.includes("docker ps -a"))).toBe(true);
    expect(local?.steps.some((s) => s.code?.includes("findstr :5433"))).toBe(true);
    const remote = fixFor("CONN_REFUSED", { engine: "postgres", host: "ec2.example.com", port: 6543 });
    expect(remote?.steps.some((s) => s.code?.includes("grep 6543"))).toBe(true);
    expect(remote?.steps.some((s) => s.code?.includes("grep 5432"))).toBe(false);
  });

  it("covers every code the backend reports", () => {
    const codes = ["CONN_DNS_FAILED", "CONN_BLOCKED_NETWORK", "CONN_PORT_NOT_ALLOWED", "CONN_TIMEOUT", "CONN_REFUSED",
      "CONN_TLS_REQUIRED", "CONN_TLS_VERIFY_FAILED", "CONN_AUTH_FAILED", "CONN_DB_NOT_FOUND", "CONN_TOO_MANY", "CONN_DOWN",
      "CONN_ERROR", "TLS_NOT_VERIFIED", "PRIV_WRITE_GRANTED", "PRIV_INSUFFICIENT"];
    for (const engine of ["postgres", "mysql", "mssql", "mongodb"]) {
      for (const code of codes) {
        const fix = fixFor(code, { engine });
        expect(fix, `${engine} ${code}`).not.toBeNull();
        expect(fix!.steps.length, `${engine} ${code}`).toBeGreaterThan(0);
      }
    }
  });
});
