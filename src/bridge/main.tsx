import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./bridge.css";

// No service worker here on purpose: a stale bridge would mislead.
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
