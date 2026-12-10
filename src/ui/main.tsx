import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "flag-icons/css/flag-icons.min.css";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// The built game works offline (see public/sw.js), and asks the browser to keep
// its saves rather than clear them when space runs short.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => undefined);
  });
}
void navigator.storage?.persist?.().catch(() => undefined);
