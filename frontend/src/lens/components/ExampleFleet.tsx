import { EngineLogo } from "../../components/EngineLogo";
import { Icon, type IconName } from "../../components/Icon";

// The landing page's fleet band, small: illustrative connections beside the sign-in form.
// Fixed, labelled as an example, and hidden from assistive technology (it is decoration here).
type Tone = "good" | "warning" | "critical";
const ROWS: { name: string; engine: string; detail: string; tone: Tone; label: string; icon: IconName; marks: [number, number, Tone][] }[] = [
  { name: "orders-legacy", engine: "mysql", detail: "MySQL 8.0, down 42 min", tone: "critical", label: "Unreachable", icon: "x", marks: [[44, 47, "critical"], [20, 20, "warning"]] },
  { name: "analytics-replica", engine: "postgres", detail: "PostgreSQL 17, 42 s behind", tone: "warning", label: "Degraded", icon: "warning", marks: [[41, 47, "warning"], [28, 30, "warning"]] },
  { name: "shop-prod", engine: "postgres", detail: "PostgreSQL 17, score 94", tone: "good", label: "Healthy", icon: "check", marks: [] },
  { name: "catalog-atlas", engine: "mongodb", detail: "MongoDB 7.0", tone: "good", label: "Healthy", icon: "check", marks: [[33, 33, "warning"]] },
  { name: "events.sqlite", engine: "sqlite", detail: "SQLite file", tone: "good", label: "Healthy", icon: "check", marks: [] },
];
const BARS = 48;

export function ExampleFleet() {
  return (
    <div className="example-fleet" aria-hidden="true">
      <p className="example-fleet-title">Every database you run, worst first</p>
      <ul className="example-fleet-rows">
        {ROWS.map((row) => {
          const bars: Tone[] = Array.from({ length: BARS }, () => "good");
          row.marks.forEach(([a, b, t]) => { for (let i = a; i <= b; i++) bars[i] = t; });
          return (
            <li key={row.name} className="example-fleet-row">
              <EngineLogo engine={row.engine} size={16} />
              <span className="example-fleet-name"><b>{row.name}</b><small>{row.detail}</small></span>
              <span className="badge" data-tone={row.tone}><Icon name={row.icon} size={13} />{row.label}</span>
              <span className="example-fleet-ribbon">{bars.map((t, i) => <i key={i} data-tone={t} />)}</span>
            </li>
          );
        })}
      </ul>
      <p className="example-fleet-note">Example connections, last 12 hours</p>
    </div>
  );
}
