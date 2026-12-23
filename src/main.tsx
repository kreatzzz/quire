import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "@fontsource-variable/inter/wght.css";
import "./index.css";
import "./pwa";
import { animateExits } from "./ui/motion";

animateExits();
setTimeout(() => void import("./ocr/auto"), 1000); // reads scans in the background

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
