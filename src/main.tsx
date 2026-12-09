// OllaConnect typography: Lato regular (body), bold (UI emphasis, translations) and black (headings).
import "@fontsource/lato/400.css";
import "@fontsource/lato/700.css";
import "@fontsource/lato/900.css";
import "@/index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/app/App";
import { os, runtime } from "@/platform/platform";

// Lets CSS adapt to the host (e.g. desktop scrollbars) without JS branches in components.
document.documentElement.dataset.platform = runtime === "desktop" ? os : "web";

const root = document.getElementById("root");
if (!root) throw new Error("Root element #root is missing from index.html");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
