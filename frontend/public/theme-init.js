// Applies the saved light/dark preference before first paint so a dark UI
// never flashes light. A classic blocking script (not inline, so the desktop
// CSP's script-src 'self' allows it). Mirrors src/lib/theme/color-mode.ts,
// which takes over once the app loads.
(() => {
    let pref = "system";
    try {
        pref = localStorage.getItem("pixivbiu.theme") || "system";
    } catch {}
    const dark = pref === "dark" || (pref !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
    const root = document.documentElement;
    root.classList.toggle("dark", dark);
    root.style.colorScheme = dark ? "dark" : "light";
})();
