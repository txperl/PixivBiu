import path from "node:path";
import { paraglideVitePlugin } from "@inlang/paraglide-js";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// main.tsx imports the App chunk only after the desktop shell's preferences are
// restored (module-level preference readers must see them). A modulepreload link
// lets the browser fetch and compile that chunk while the preference read is in
// flight; it doesn't execute the module, so that ordering is kept.
function preloadAppChunk(): Plugin {
    return {
        name: "pixivbiu:preload-app-chunk",
        apply: "build",
        transformIndexHtml: {
            order: "post",
            handler(html, ctx) {
                const bundle = ctx.bundle;
                if (!bundle) return;
                const app = Object.values(bundle).find(
                    (c) => c.type === "chunk" && c.facadeModuleId?.endsWith("/src/app/App.tsx"),
                );
                if (!app || app.type !== "chunk") return;
                return [app.fileName, ...app.imports]
                    .filter((file) => !html.includes(`/${file}"`))
                    .map((file) => ({
                        tag: "link",
                        attrs: { rel: "modulepreload", crossorigin: true, href: `/${file}` },
                        injectTo: "head" as const,
                    }));
            },
        },
    };
}

// https://vite.dev/config/
export default defineConfig({
    plugins: [
        react(),
        tailwindcss(),
        preloadAppChunk(),
        paraglideVitePlugin({
            project: "./src/i18n/project.inlang",
            outdir: "./src/i18n/generated",
            // No `preferredLanguage` — the LocaleProvider reads `app.language`
            // from GET /api/v1/config on mount and resolves `auto` against
            // navigator.language itself, so the persisted config stays the
            // single source of truth. `localStorage` only serves as a
            // first-paint cache.
            strategy: ["localStorage", "baseLocale"],
            emitTsDeclarations: true,
        }),
    ],
    resolve: {
        alias: {
            "@": path.resolve(__dirname, "./src"),
        },
    },
    build: {
        // Emit straight into the Go `internal/web` package so go:embed bakes
        // the SPA into the server binary (single self-contained artifact).
        // outDir sits outside the frontend root; emptyOutDir:false preserves
        // the committed dist/.gitkeep (which keeps backend-only `go build`
        // compiling). The build script cleans previous outputs before Vite,
        // so repeated builds cannot embed stale hashed assets into the core.
        outDir: path.resolve(__dirname, "../internal/web/dist"),
        emptyOutDir: false,
    },
    server: {
        proxy: {
            // 127.0.0.1, not localhost: the backend binds IPv4 loopback by
            // default, but localhost can resolve to ::1 (IPv6) under Node/Bun
            // and the proxy would then fail to reach a running server.
            "/api": "http://127.0.0.1:4001",
        },
    },
});
