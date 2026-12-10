import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/globals.css";
import { applyDesktopChrome } from "@/lib/desktop-chrome";
import { restoreDesktopPreferences } from "@/lib/preferences";
import { initColorMode } from "@/lib/theme/color-mode";
import { initSeedColor } from "@/lib/theme/seed-color";

// Before first paint: mark <html> with the Electron shell's window chrome.
const disposeDesktopChrome = applyDesktopChrome();
if (import.meta.hot) import.meta.hot.dispose(disposeDesktopChrome);

async function start() {
    await restoreDesktopPreferences();
    // theme-init.js painted from localStorage; re-apply now that the desktop
    // shell's saved preferences (authoritative there) have been restored, and
    // generate the colour scheme from the saved seed before anything renders.
    initColorMode();
    initSeedColor();
    const { default: App } = await import("@/app/App");
    createRoot(document.getElementById("root") as HTMLElement).render(
        <StrictMode>
            <App />
        </StrictMode>,
    );
}

void start();
