import React, { lazy } from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import { LoadingScreen } from "./components/common";
import { OnDemand } from "./components/common/OnDemand";
import { MissingPartNotice } from "./components/common/MissingPartNotice";
import { checkServer } from "./store/serverStatus";

// Asked once, early: features that need the server wait for the answer
void checkServer();

// Removes service workers left by earlier versions
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    for (const registration of registrations) {
      registration.unregister();
    }
  });
}

// The app has its own zoom, so browser zoom is blocked (Ctrl+wheel and Ctrl +/-/0)
document.addEventListener('wheel', (e) => {
  if (e.ctrlKey) {
    e.preventDefault();
  }
}, { passive: false });

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '0')) {
    e.preventDefault();
  }
});

const App = lazy(() => import("./App"));

// Local development tools (optional, untracked src/dev folder), loaded with ?bench.
// Dead code in production builds, so nothing of it is bundled.
const devBench = import.meta.env.DEV && new URLSearchParams(window.location.search).has("bench")
  ? import.meta.glob<{ startBench: () => Promise<void> }>("./dev/bench.ts")["./dev/bench.ts"]
  : undefined;

if (devBench) {
  void devBench().then((m) => m.startBench());
} else {
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <OnDemand fallback={<div className="h-dvh"><LoadingScreen /></div>}>
        <App />
      </OnDemand>
      <MissingPartNotice />
    </React.StrictMode>
  );
}
