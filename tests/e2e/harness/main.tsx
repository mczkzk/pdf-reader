// The real app, with the Tauri side and the system dialogs replaced (see vite.config.ts).
import React from "react";
import ReactDOM from "react-dom/client";

import App from "@/App";
import { KindleWindow } from "@/features/kindle/KindleWindow";

import "./harness.css";

// In the app this is a second window, told apart by its label (src/main.tsx).
const isKindleWindow = new URLSearchParams(location.search).get("window") === "kindle";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {isKindleWindow ? <KindleWindow /> : <App />}
  </React.StrictMode>,
);
