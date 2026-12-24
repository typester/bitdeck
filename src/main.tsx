import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { links } from "./links.ts";
import { watchVersion } from "./version.ts";
import "./index.css";

const typing = () => {
  const at = document.activeElement;
  return at instanceof HTMLInputElement && at.type !== "number" && at.value !== "";
};
// The race has measured what a reload would lose.
if (import.meta.env.PROD) watchVersion(__VERSION__, () => typing() || links.race.get() !== null);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
