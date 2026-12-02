import { Link } from "react-router-dom";

import { EngineLogo } from "../../components/EngineLogo";
import { ENGINE_LABEL, ENV_LABEL, STATE_META, formatSince, timeAgo } from "../status";
import type { Connection } from "../types";
import { StateBadge } from "./StateBadge";

/** A database on the fleet board: a taped printout with its state, latency trend and three figures.
 *  The whole card opens the drawer (?open=id) so the board stays in place behind it. */
export function DbCard({ c, open, index }: { c: Connection; open: boolean; index: number }) {
  const meta = STATE_META[c.current_state] ?? STATE_META.unknown;
  const values = c.sparkline ?? [];
  const max = Math.max(1, ...values.filter((v): v is number => v != null)) * 1.2;
  const last = values.at(-1);
  const since = formatSince(c.last_state_change_at);
  return (
    <li className="db-card" data-tone={meta.tone} style={{ "--i": index } as React.CSSProperties}>
      <Link className="db-card-link" to={`?open=${c.id}`} aria-current={open ? "true" : undefined}
            aria-label={`${c.name}, ${meta.label}. Open its report`}>
        <span className="db-card-head">
          <EngineLogo engine={c.engine} size={18} />
          <span className="db-card-name">{c.name}</span>
          <StateBadge state={c.current_state} />
        </span>
        <span className="db-card-meta">
          {c.server_version ?? ENGINE_LABEL[c.engine] ?? c.engine} · {ENV_LABEL[c.environment] ?? c.environment}
          {since ? ` · ${meta.label.toLowerCase()} for ${since}` : ""}
        </span>
        <span className="db-card-trend" aria-hidden="true">
          {values.length === 0
            ? <span className="db-card-trend-empty">No checks yet</span>
            : values.map((v, i) => (v == null
              ? <i key={i} className="is-miss" />
              : <i key={i} style={{ "--h": (v / max).toFixed(3) } as React.CSSProperties} />))}
        </span>
        <span className="db-card-figs">
          <span><b>{c.is_paused ? "paused" : last != null ? `${last} ms` : "none"}</b>latency</span>
          <span><b>{c.health_score ?? "–"}</b>score</span>
          <span><b>{c.is_paused ? "–" : timeAgo(c.last_checked_at)}</b>last check</span>
        </span>
        {c.tags.length > 0 && <span className="db-card-tags">{c.tags.map((t) => <span key={t} className="tag">{t}</span>)}</span>}
      </Link>
    </li>
  );
}
