import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { Icon } from "../../components/Icon";

// Same hand-over as the landing page: the URL waits in this tab's session storage and the
// add-connection page reads it once. Nothing is sent until the user continues there.
const CONNECT_URL_KEY = "lens:connect-url";

/** The landing page's URL bar: paste a connection URL and go straight to the add-connection wizard. */
export function ConnectBar({ id = "connect-url", placeholder = "postgresql://user@host:5432/database" }: {
  id?: string;
  placeholder?: string;
}) {
  const navigate = useNavigate();
  const [value, setValue] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    try {
      if (value.trim()) sessionStorage.setItem(CONNECT_URL_KEY, value.trim());
    } catch {
      /* storage blocked: the wizard still opens, with an empty field */
    }
    navigate("/lens/connections/new");
  }
  return (
    <form className="connect-bar" onSubmit={submit}>
      <Icon name="sources" size={20} className="connect-bar-icon" />
      <label className="sr-only" htmlFor={id}>Connection URL</label>
      <input id={id} className="mono" value={value} onChange={(e) => setValue(e.target.value)}
             placeholder={placeholder} autoComplete="off" spellCheck={false} />
      <button className="btn primary" type="submit">Test and connect <Icon name="arrow" size={16} /></button>
    </form>
  );
}
