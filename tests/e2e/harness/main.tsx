// The real app, with the Tauri side and the system dialogs replaced (see vite.config.ts).
import React from "react";
import ReactDOM from "react-dom/client";

import App from "@/App";

import "./harness.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
