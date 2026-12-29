import "@fontsource-variable/instrument-sans/index.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/app.css";
import "./styles/redesign.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import App from "./App";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);

// Fade out the first-paint loader from index.html once React has committed its first frame.
function dismissBoot() {
  const boot = document.getElementById("sv-boot");
  if (!boot) return;
  boot.classList.add("is-done");
  window.setTimeout(() => boot.remove(), 450);
}
requestAnimationFrame(() => requestAnimationFrame(dismissBoot));
