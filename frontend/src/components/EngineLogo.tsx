import { Icon } from "./Icon";

// The same engine logos the landing page uses (public/assets/icons). SQL Server has no logo in the
// set, so it gets the generic database drawing, as on the landing page.
const FILES: Record<string, string> = {
  postgres: "postgres",
  mysql: "mysql",
  mssql: "ui-database",
  mongodb: "mongodb",
  sqlite: "sqlite",
};

/** An engine's logo on a white tile. Decorative: the engine's name is always written beside it. */
export function EngineLogo({ engine, size = 18 }: { engine: string; size?: number }) {
  const file = FILES[engine];
  return (
    <span className="engine-logo" style={{ width: size + 12, height: size + 12 }} aria-hidden="true">
      {file ? <img src={`/assets/icons/${file}.svg`} alt="" width={size} height={size} /> : <Icon name="sources" size={size} />}
    </span>
  );
}
