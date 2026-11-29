import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { trackKeyboard } from "./keyboard";
import "./styles/index.css";

if (window.visualViewport) trackKeyboard(window.visualViewport, document.documentElement);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
