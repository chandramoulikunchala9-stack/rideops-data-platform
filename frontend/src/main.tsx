import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/lens.css";

// The saved theme applies everywhere, account screens included; light by default, like the landing page.
try {
  const theme = localStorage.getItem("rideops-theme") ?? "light";
  if (theme !== "system") document.documentElement.setAttribute("data-theme", theme);
} catch {
  document.documentElement.setAttribute("data-theme", "light");
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
