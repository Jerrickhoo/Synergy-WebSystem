import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import { AppProvider } from "./state/AppContext.jsx";
import { GoogleSyncProvider } from "./components/GoogleSyncProvider.jsx";
import "./styles.css";
import "./planning.css";
import "./discovery.css";
import "./match-overlays.css";
import "./shared-ui.css";
import "./profile-pages.css";
import "./mentorship.css";
import "./theme.css";
import "./founder-ux.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <AppProvider>
      <GoogleSyncProvider>
        <App />
      </GoogleSyncProvider>
    </AppProvider>
  </StrictMode>,
);
