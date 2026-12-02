// What a failed or warning connection-test stage means and how to fix it, written for the person
// connecting the database. One catalogue for the wizard, the connection page and the drawer.
// Codes: backend lens/adapters/*.py classify(), lens/security/netguard.py, lens/connections/service.py.

export interface HelpContext {
  engine?: string;
  tlsMode?: string;
  /** undefined when unknown (a saved connection's secret is never sent back). */
  hasCa?: boolean;
  host?: string;
  port?: number | string | null;
  username?: string | null;
  database?: string | null;
  /** The failing stage's own message, for codes that cover more than one cause. */
  message?: string;
  egressIps?: string[];
}

export interface FixStep {
  text: string;
  /** A command or config line to run or paste, shown copyable. */
  code?: string;
}

export interface Fix {
  title: string;
  /** One short line for tight spaces (the drawer). */
  summary: string;
  causes: string[];
  steps: FixStep[];
}

/** A database on this machine, in Docker, or on a private network: these usually run without TLS. */
export function isLocalHost(host: string | null | undefined): boolean {
  const h = (host ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return false;
  if (h === "localhost" || h.endsWith(".localhost") || h === "host.docker.internal" || h === "::1") return true;
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** How to check whether a local or Docker database has TLS on. */
function localTlsCheck(engine: string | undefined, user: string): FixStep {
  if (engine === "mysql") return { text: "Check whether TLS is on (DISABLED means off):", code: "docker exec -it <container> mysql -u root -p -e \"SHOW VARIABLES LIKE 'have_ssl';\"" };
  if (engine === "mongodb") return { text: "MongoDB has TLS off unless net.tls is set in mongod.conf or on the command line." };
  return { text: "Check whether TLS is on (the official Docker image ships with it off):", code: `docker exec -it <container> psql -U ${user} -d postgres -c "SHOW ssl;"` };
}

function localNoTlsFix(engine: string | undefined, user: string, name: string): Fix {
  return {
    title: "This local database most likely has TLS off",
    summary: "local databases usually have TLS off; choose Disabled",
    causes: [
      `${name} on this machine, in Docker or on a private network usually runs without TLS, so Require and the Verify modes can't connect.`,
    ],
    steps: [
      localTlsCheck(engine, user),
      { text: "If it is off, go Back to Security & network and choose Disabled. Traffic stays on your machine or network. If Disabled is greyed out, a workspace owner can switch on \"Allow unencrypted connections\" right there." },
      { text: "If it is on, choose Require, or Verify CA with the server's certificate uploaded." },
    ],
  };
}

const ENGINE_NAME: Record<string, string> = {
  postgres: "PostgreSQL", mysql: "MySQL", mssql: "SQL Server", mongodb: "MongoDB", sqlite: "SQLite",
};
const DEFAULT_PORT: Record<string, number> = { postgres: 5432, mysql: 3306, mssql: 1433, mongodb: 27017 };

function lensAddress(ctx: HelpContext): string {
  return ctx.egressIps?.length
    ? `Lens's address (${ctx.egressIps.join(", ")})`
    : "the public IP of the machine Lens runs on";
}

function portOf(ctx: HelpContext): number | string {
  return ctx.port || DEFAULT_PORT[ctx.engine ?? ""] || "the database port";
}

/** Where to open the port, for the common places a database runs. */
function firewallSteps(ctx: HelpContext): FixStep[] {
  const port = portOf(ctx);
  const from = ctx.egressIps?.length ? ctx.egressIps.map((ip) => `${ip}/32`).join(", ") : "your Lens IP/32";
  return [
    { text: `Allow inbound TCP ${port} from ${lensAddress(ctx)} in the cloud firewall. AWS EC2 or RDS: the instance's security group (inbound rule, source ${from}); RDS must also be "Publicly accessible". Azure: the network security group or server firewall. Google Cloud: a VPC firewall rule, or Cloud SQL "Authorized networks". MongoDB Atlas: Network Access.` },
    { text: "Allow it in the server's own firewall too, if it has one:", code: `sudo ufw allow ${port}/tcp        # Ubuntu\nsudo firewall-cmd --add-port=${port}/tcp --permanent && sudo firewall-cmd --reload   # RHEL, Amazon Linux` },
  ];
}

/** Make the database listen on its network interface, not only on localhost. */
function listenStep(engine: string | undefined): FixStep | null {
  switch (engine) {
    case "postgres":
      return { text: "PostgreSQL listens only on localhost by default. In postgresql.conf set this, then restart PostgreSQL:", code: "listen_addresses = '*'" };
    case "mysql":
      return { text: "MySQL may listen only on localhost. In my.cnf (or mysqld.cnf) under [mysqld] set this, then restart MySQL:", code: "bind-address = 0.0.0.0" };
    case "mongodb":
      return { text: "MongoDB listens only on localhost by default. In mongod.conf set this, then restart mongod:", code: "net:\n  bindIp: 0.0.0.0" };
    case "mssql":
      return { text: "In SQL Server Configuration Manager, enable TCP/IP under Network Configuration and set TCP port 1433 for IPAll, then restart the SQL Server service." };
    default:
      return null;
  }
}

/** How to find the certificate the server presents, so it can be uploaded as the CA. */
function caSourceStep(engine: string | undefined): FixStep {
  switch (engine) {
    case "postgres":
      return { text: "On the database server, find the certificate it uses. For a self-signed certificate the file in ssl_cert_file is its own CA; if ssl_ca_file is set, upload that file instead:", code: "sudo -u postgres psql -c \"SHOW ssl;\" -c \"SHOW ssl_cert_file;\" -c \"SHOW ssl_ca_file;\"" };
    case "mysql":
      return { text: "On the database server, find the CA file MySQL uses (MySQL's auto-generated certificates come with ca.pem in the data directory):", code: "SHOW VARIABLES LIKE 'ssl_ca';" };
    case "mongodb":
      return { text: "The CA file is the one set as net.tls.CAFile in mongod.conf." };
    default:
      return { text: "Ask whoever runs the server for the CA certificate (a PEM file starting with -----BEGIN CERTIFICATE-----)." };
  }
}

const MANAGED_CA_STEP: FixStep = {
  text: "Managed databases that sign with their own CA need it uploaded even for Verify full: AWS RDS and Aurora (the global-bundle.pem from AWS's RDS SSL documentation), Google Cloud SQL (server-ca.pem from the instance's Connections page), Supabase (the CA from Database settings). Azure, Neon and MongoDB Atlas use public CAs and need nothing.",
};

const PASTE_CA_STEP: FixStep = {
  text: "Copy the file to your computer (for example with scp), then paste or upload it in Security & network, under CA certificate. It is a public certificate, never the .key file.",
};

export function fixFor(code: string | null | undefined, ctx: HelpContext = {}, stage?: string): Fix | null {
  const engine = ctx.engine;
  const name = ENGINE_NAME[engine ?? ""] ?? "the database";
  const port = portOf(ctx);
  const user = ctx.username || "lens_ro";
  const db = ctx.database || "your_db";
  const msg = (ctx.message ?? "").toLowerCase();
  const local = isLocalHost(ctx.host);

  // TLS stage passed but without encryption (no code, just a warning).
  if (!code && stage === "TLS") {
    return {
      title: "The connection is not encrypted",
      summary: "the connection works but is not encrypted",
      causes: ["TLS is set to Disabled, or the server does not offer TLS."],
      steps: [
        { text: "The password and query results cross the network in plain text. That is fine on a private network you trust, not across the internet." },
        { text: `Turn TLS on in ${name}, then choose Require or a Verify mode in Security & network.` },
      ],
    };
  }

  switch (code) {
    case "CONN_DNS_FAILED":
      return {
        title: "The host name was not found",
        summary: "check the host name or its DNS record, then re-test",
        causes: ["A typo in the host name.", "The DNS record was just created and has not spread yet, or it was deleted.", "The name only resolves inside a private network (a VPC or office DNS)."],
        steps: [
          { text: "Copy the host name again from your provider's console. For EC2, use the instance's Public IPv4 DNS or public IP, or an Elastic IP so it doesn't change on restart." },
          { text: "Check that it resolves from the internet:", code: `nslookup ${ctx.host || "db.example.com"}` },
          ...(engine === "mongodb" ? [{ text: "For mongodb+srv:// URLs the cluster needs SRV records. Use the exact connection string from Atlas." }] : []),
        ],
      };

    case "CONN_BLOCKED_NETWORK":
      if (msg.includes("socket") || msg.includes("local file")) {
        return {
          title: "Socket paths are not allowed",
          summary: "use a host name or IP address, not a socket path",
          causes: ["The host is a Unix socket path or a local file, which Lens never opens."],
          steps: [{ text: "Use the database's host name or IP address and its TCP port." }],
        };
      }
      return {
        title: "This address is private",
        summary: "use the database's public host name or IP",
        causes: [
          "The host resolves to a private or internal address (10.x, 172.16-31.x, 192.168.x, 127.0.0.1, a cloud metadata IP). Lens blocks these so it can't be pointed at internal systems.",
          "EC2 and VM consoles show a private IP (often 172.31.x.x) next to the public one.",
        ],
        steps: [
          { text: "Use the public IP or public DNS name instead. For EC2, that is Public IPv4 address or Public IPv4 DNS, ideally an Elastic IP." },
          { text: "If you run Lens yourself and the database really is on your own network, the Lens server admin can allow private addresses:", code: "ALLOW_PRIVATE_NETWORKS=true" },
        ],
      };

    case "CONN_PORT_NOT_ALLOWED":
      return {
        title: `Port ${port} is not allowed`,
        summary: "use the database's standard port, or ask an admin to allow this one",
        causes: [
          `Lens only connects to the standard database ports (such as ${DEFAULT_PORT[engine ?? ""] ?? "5432, 3306, 1433 and 27017"}) unless a workspace admin allows more. This keeps it from being used to probe other services.`,
        ],
        steps: [
          { text: `Check the port. ${name} usually listens on ${DEFAULT_PORT[engine ?? ""] ?? "its standard port"}; a different one is normal when several databases share a machine, or when Docker maps the port (for example 5433:5432).` },
          { text: `If ${port} is right, allow it for this workspace. Admins can do it with the button below; anyone else, ask a workspace admin.` },
        ],
      };

    case "CONN_TIMEOUT":
      return {
        title: "No answer from the server",
        summary: "allow Lens's address through the firewall, then re-test",
        causes: [
          `A firewall drops traffic to port ${port} before it reaches the server. This is the most common cause.`,
          "The database is only reachable inside a private network (no public IP, or not publicly accessible).",
          "The server or the instance is stopped.",
        ],
        steps: [
          ...firewallSteps(ctx),
          { text: "Make sure the instance is running and has a public IP." },
          ...(listenStep(engine) ? [listenStep(engine)!] : []),
        ],
      };

    case "CONN_REFUSED":
      if (local) {
        return {
          title: `Nothing is listening on port ${port}`,
          summary: `nothing listens on port ${port}; start the database or fix the port`,
          causes: [
            `No database answers on ${ctx.host}:${port}. The database (or its Docker container) is stopped, or it uses another port.`,
            "Docker: the container's host port is the left side of its mapping (in 5433:5432, connect to 5433). Two containers can't share one host port.",
          ],
          steps: [
            { text: "List containers, including stopped ones, and read the Ports column of yours:", code: "docker ps -a --format \"table {{.Names}}\\t{{.Status}}\\t{{.Ports}}\"" },
            { text: "If it is stopped, start it:", code: "docker start <container>" },
            { text: `If it maps a different host port, use that port here. If that port is already taken by another database, change the mapping in its docker-compose.yml (for example "${port}:5432") and recreate it. Data in a named volume is kept:`, code: "docker compose up -d" },
            { text: "Not in Docker: see what is listening on the port:", code: `netstat -ano | findstr :${port}        # Windows\nsudo ss -ltnp | grep ${port}             # Linux, macOS: lsof -iTCP:${port} -sTCP:LISTEN` },
            { text: "If Lens itself runs in Docker, localhost means Lens's own container: use host.docker.internal instead." },
          ],
        };
      }
      return {
        title: "The server refused the connection",
        summary: "the host answered but nothing listens on that port; check the port and that the server is up",
        causes: [
          `Nothing listens on port ${port}: ${name} is stopped, or uses another port.`,
          "The database only listens on localhost, so outside connections are turned away.",
        ],
        steps: [
          { text: "Check that the database is running on the server and which address and port it listens on:", code: `${engine === "postgres" ? "sudo systemctl status postgresql\n" : engine === "mysql" ? "sudo systemctl status mysql\n" : engine === "mongodb" ? "sudo systemctl status mongod\n" : ""}sudo ss -ltnp | grep ${port}` },
          { text: "If it listens on 127.0.0.1 only, it accepts local connections only. If it isn't listed at all, it is stopped or on another port." },
          ...(listenStep(engine) ? [listenStep(engine)!] : []),
          { text: `Check the port in the connection details (${name} default: ${DEFAULT_PORT[engine ?? ""] ?? "see your provider"}).` },
        ],
      };

    case "CONN_TLS_REQUIRED":
      if (msg.includes("workspace")) {
        return {
          title: "Unencrypted connections are turned off",
          summary: "choose Require, or ask an owner to allow unencrypted connections",
          causes: ["TLS is set to Disabled, and this workspace only allows encrypted connections."],
          steps: [
            ...(local
              ? [{ text: "Local databases usually have TLS off, so Disabled is the right choice: a workspace owner switches on \"Allow unencrypted connections\" on the Security & network step." }]
              : [{ text: "Choose Require in Security & network if the server supports TLS." }]),
            { text: "If the server has no TLS and sits on a network you trust, a workspace owner can switch on \"Allow unencrypted connections\" on the Security & network step." },
          ],
        };
      }
      if (ctx.tlsMode === "disable") {
        return {
          title: "The server requires encryption",
          summary: "the server requires TLS; choose Require",
          causes: ["Lens connected without TLS, and the server only accepts encrypted connections."],
          steps: [{ text: "Choose Require in Security & network, then re-test. Use a Verify mode once you have the CA certificate." }],
        };
      }
      if (local) return localNoTlsFix(engine, user, name);
      return {
        title: "The server does not offer encryption",
        summary: "the server has TLS turned off; turn it on, or choose Disabled on a trusted network",
        causes: [`TLS is set to ${ctx.tlsMode ?? "on"}, but ${name} has TLS turned off. Self-installed servers often ship this way.`],
        steps: [
          ...(engine === "postgres" ? [{ text: "Turn TLS on in postgresql.conf, pointing at a certificate and key, then restart PostgreSQL. Ubuntu's packages include a self-signed pair:", code: "ssl = on\nssl_cert_file = '/etc/ssl/certs/ssl-cert-snakeoil.pem'\nssl_key_file = '/etc/ssl/private/ssl-cert-snakeoil.key'" }] : []),
          ...(engine === "mysql" ? [{ text: "MySQL 8 turns TLS on automatically when it finds certificates in its data directory. Check with:", code: "SHOW VARIABLES LIKE 'have_ssl';" }] : []),
          ...(engine === "mongodb" ? [{ text: "Turn TLS on in mongod.conf (net.tls.mode: requireTLS, with certificateKeyFile), then restart mongod." }] : []),
          ...(engine === "mssql" ? [{ text: "In SQL Server Configuration Manager, assign a certificate under Protocols for MSSQLSERVER, then restart the service." }] : []),
          { text: "Or, only on a private network you trust: choose Disabled. A workspace owner must switch on \"Allow unencrypted connections\" on the Security & network step first." },
        ],
      };

    case "CONN_TLS_VERIFY_FAILED": {
      if (local) return localNoTlsFix(engine, user, name);
      if (ctx.tlsMode === "verify-ca" && ctx.hasCa === false && engine === "postgres") {
        return {
          title: "Verify CA needs the server's certificate",
          summary: "upload the server's CA certificate, or choose Verify full or Require",
          causes: ["With Verify CA, PostgreSQL checks the server against a CA certificate you provide. None was uploaded, and PostgreSQL can't fall back to the public CA list in this mode."],
          steps: [
            { text: "Self-hosted server (EC2, a VM, your own machine): upload its certificate." },
            caSourceStep(engine),
            PASTE_CA_STEP,
            { text: "Managed database with a public certificate (Azure, Neon, Atlas): choose Verify full instead. No upload needed." },
            { text: "To get connected now, choose Require: encrypted, but the certificate isn't checked." },
          ],
        };
      }
      const hostMismatch = msg.includes("host name") || msg.includes("hostname") || msg.includes("does not match");
      return {
        title: hostMismatch ? "The certificate is for a different host name" : "The server's certificate could not be verified",
        summary: "add the CA certificate, or choose Require for a self-signed server",
        causes: [
          "The server uses a self-signed certificate, or one from a private CA. This is the default on EC2, VMs and Docker images.",
          ...(ctx.tlsMode === "verify-full" ? ["Verify full also checks the host name: the certificate must name the exact host you typed. An IP address or a different DNS name fails."] : []),
          "The certificate has expired.",
        ],
        steps: [
          ...(ctx.tlsMode === "verify-full" ? [{ text: "Connect with the host name printed on the certificate, not an IP address. Or choose Verify CA, which skips the host name check." }] : []),
          MANAGED_CA_STEP,
          { text: "Self-hosted server: upload its certificate as the CA." },
          caSourceStep(engine),
          PASTE_CA_STEP,
          { text: "To get connected now, choose Require: encrypted, but the certificate isn't checked. Avoid it for production." },
        ],
      };
    }

    case "CONN_AUTH_FAILED": {
      if (engine === "postgres" && msg.includes("pg_hba")) {
        const ip = /host "([^"]+)"/.exec(ctx.message ?? "")?.[1];
        const tlsOff = msg.includes("no encryption");
        return {
          title: "The server does not allow this connection",
          summary: "add a pg_hba.conf rule for Lens's address, then reload",
          causes: [
            `PostgreSQL's pg_hba.conf has no rule allowing user ${user} to reach database ${db} from ${ip ?? "Lens's address"}.`,
            ...(tlsOff ? ["Lens connected without TLS, and the matching rules may be hostssl lines, which only accept encrypted connections."] : []),
          ],
          steps: [
            { text: "Add a line to pg_hba.conf on the server (find it with SHOW hba_file;):", code: `hostssl  ${db}  ${user}  ${ip ?? "203.0.113.5"}/32  scram-sha-256` },
            { text: "Reload PostgreSQL. No restart needed:", code: "sudo -u postgres psql -c \"SELECT pg_reload_conf();\"" },
            ...(tlsOff ? [{ text: "If you keep TLS Disabled, use host instead of hostssl. Better: turn TLS on and choose Require." }] : []),
          ],
        };
      }
      const steps: FixStep[] = [{ text: "Retype the username and password. If the password came from a URL, special characters must have been URL-encoded." }];
      if (engine === "postgres") {
        steps.push({ text: "Check the user exists and can log in (run as an admin):", code: `SELECT rolname, rolcanlogin FROM pg_roles WHERE rolname = '${user}';` });
        steps.push({ text: "Reset the password if needed:", code: `ALTER ROLE ${user} WITH LOGIN PASSWORD 'new-password';` });
      } else if (engine === "mysql") {
        steps.push({ text: "MySQL users are user@host. The user must exist for the host Lens connects from ('%' means any):", code: `SELECT user, host, plugin FROM mysql.user WHERE user = '${user}';\nCREATE USER '${user}'@'%' IDENTIFIED BY 'new-password';` });
      } else if (engine === "mongodb") {
        steps.push({ text: "The user must be checked against the database it was created in. If that isn't admin, add authSource to the URL:", code: "?authSource=the_db_the_user_was_created_in" });
      } else if (engine === "mssql") {
        steps.push({ text: "SQL Server must allow SQL logins: in SSMS, Server properties → Security → \"SQL Server and Windows Authentication mode\", then restart the service. Check the login is enabled." });
      }
      return {
        title: "Sign-in was rejected",
        summary: "check the user name and password, then re-test",
        causes: ["Wrong username or password.", "The user doesn't exist, can't log in, or isn't allowed from Lens's address."],
        steps,
      };
    }

    case "CONN_DB_NOT_FOUND": {
      const steps: FixStep[] = [];
      if (engine === "postgres") {
        steps.push({ text: "List the databases on the server and copy the exact name (names are case-sensitive):", code: "SELECT datname FROM pg_database WHERE NOT datistemplate;" });
        steps.push({ text: "If it exists, let the user connect to it:", code: `GRANT CONNECT ON DATABASE ${db} TO ${user};` });
      } else if (engine === "mysql") {
        steps.push({ text: "List the databases and grant the user read access:", code: `SHOW DATABASES;\nGRANT SELECT ON ${db}.* TO '${user}'@'%';` });
      } else if (engine === "mssql") {
        steps.push({ text: "Map the login to a user in that database:", code: `USE ${db};\nCREATE USER ${user} FOR LOGIN ${user};\nALTER ROLE db_datareader ADD MEMBER ${user};` });
      } else {
        steps.push({ text: "Check the database name for typos and letter case." });
      }
      return {
        title: "The database was not found",
        summary: "the database name does not exist on that server, or the user can't open it",
        causes: ["A typo or a difference in letter case.", "The database exists, but this user may not connect to it."],
        steps,
      };
    }

    case "CONN_TOO_MANY":
      return {
        title: "The server is full",
        summary: "the server is at its connection limit; Lens will retry on the next check",
        causes: ["Every connection slot is in use, often by an application with a leaking pool."],
        steps: [
          { text: "Lens retries on the next check. If it keeps happening, find out who holds the connections:", code: engine === "mysql" ? "SHOW PROCESSLIST;\nSHOW VARIABLES LIKE 'max_connections';" : engine === "postgres" ? "SELECT usename, application_name, count(*) FROM pg_stat_activity GROUP BY 1, 2 ORDER BY 3 DESC;\nSHOW max_connections;" : "Check the server's active connections and its limit." },
          { text: "Raise the limit, or put a connection pooler (such as PgBouncer) in front." },
        ],
      };

    case "CONN_DOWN":
      return {
        title: "The server is starting up or shutting down",
        summary: "the server is restarting; re-test in a minute",
        causes: ["The database is restarting, recovering, or being stopped."],
        steps: [{ text: "Wait a minute and re-test. If it stays this way, check the database's log on the server." }],
      };

    case "TLS_NOT_VERIFIED":
      return {
        title: "Encrypted, but the certificate isn't checked",
        summary: "encrypted, but this driver can't verify the certificate",
        causes: ["Lens's SQL Server driver encrypts the connection but can't verify the server's certificate, so the Verify modes behave like Require."],
        steps: [{ text: "Nothing to fix to connect. If you need a verified identity, restrict the server's firewall to Lens's address." }],
      };

    case "PRIV_WRITE_GRANTED":
      return {
        title: "This user can change data",
        summary: "use a read-only user",
        causes: ["The user has write or admin rights. Lens never writes, but a read-only user limits the damage if its credentials ever leak."],
        steps: [{ text: "Create a read-only user (when adding a connection, the test shows the SQL for one), switch the connection to it, and re-test." }],
      };

    case "PRIV_INSUFFICIENT":
      return {
        title: "Some metrics need one more grant",
        summary: "grant pg_monitor for full metrics",
        causes: ["The user is read-only (good), but can't see other sessions, slow queries or locks."],
        steps: [{ text: "Grant the built-in monitoring role (read-only), then re-test:", code: `GRANT pg_monitor TO ${user};` }],
      };

    case "CONN_ERROR":
      return {
        title: "The connection failed",
        summary: "read the server's message, fix the cause, then re-test",
        causes: ["Lens didn't recognise this error, so the server's own message is shown above."],
        steps: [
          { text: "Search the message in your database's documentation. It usually names the setting involved." },
          { text: "Check each detail: host, port, username, password, database and TLS mode." },
        ],
      };

    default:
      return null;
  }
}

/** Which TLS mode to pick, by where the database runs. Shown on the Security & network step. */
export const TLS_GUIDE: { where: string; pick: string; why: string }[] = [
  {
    where: "Managed cloud database (AWS RDS or Aurora, Google Cloud SQL, Azure, Neon, Supabase, MongoDB Atlas)",
    pick: "Verify full",
    why: "Connect with the provider's host name. RDS, Aurora, Cloud SQL and Supabase sign with their own CA: upload it below (AWS: global-bundle.pem). Azure, Neon and Atlas need nothing.",
  },
  {
    where: "Your own server (an EC2 instance, a VM, a machine you run)",
    pick: "Require, or Verify CA",
    why: "Self-installed databases use a self-signed certificate, which Verify full rejects. Require encrypts without checking it. Verify CA also checks it if you upload the server's certificate. If TLS is off on the server, turn it on, or use Disabled on a trusted network.",
  },
  {
    where: "A database on your own network (localhost, Docker, an office LAN)",
    pick: "Disabled",
    why: "These usually have TLS off (the official Docker images do), so Require and the Verify modes fail. A workspace owner switches on \"Allow unencrypted connections\" below. Private addresses must also be allowed on the Lens server (ALLOW_PRIVATE_NETWORKS).",
  },
];
