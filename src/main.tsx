import "@fontsource-variable/onest";
import "@fontsource-variable/fraunces";
import "@fontsource-variable/geist-mono";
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
