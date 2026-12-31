import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import { CrashScreen } from "./components/CrashScreen";
import { KindleWindow } from "./features/kindle/KindleWindow";
import "./index.css";

// Mirrors `WINDOW_LABEL` in src-tauri/src/kindle/mod.rs.
const isKindleWindow = getCurrentWindow().label === "kindle";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <CrashScreen>
      {isKindleWindow ? <KindleWindow /> : <App />}
    </CrashScreen>
  </React.StrictMode>,
);
