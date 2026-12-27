import http from "node:http";
import { Readable } from "node:stream";
import { protocol, type Session } from "electron";
import {
    APP_CONTENT_SECURITY_POLICY,
    CORE_SCHEME,
    isTrustedCoreURL,
} from "./security";

// The renderer keeps a stable security/storage origin in its in-memory session.
// The sidecar's changing loopback port stays private to the main process; API
// calls and SSE flow through the session's protocol and fetch, images through
// their own connection pool (see IMAGE_PATH). UI preferences are persisted
// separately by preferences.ts.
export { CORE_BASE_URL, CORE_ORIGIN } from "./security";

// ses.fetch shares Chromium's 6-connections-per-host pool, and SSE holds one
// of them for good. A grid of uncached thumbnails filled the rest, and every
// API call queued behind the whole batch: measured on a 30-50 image ranking
// page, a local /health call went from ~3 ms to a median of 0.6-0.8 s (up to
// 2.2 s) while the grid loaded. Image requests therefore bypass Chromium and
// use Node's HTTP client with a pool of their own, leaving the session's
// connections to API calls and SSE.
const IMAGE_PATH = /^\/api\/v1\/(?:proxy\/img|comment-(?:stamps|emojis)\/[1-9]\d*\/image)$/;
// More than Chromium's 6 so a screenful of thumbnails streams in parallel;
// the core fetches them over one multiplexed HTTP/2 connection to Pixiv.
const IMAGE_SOCKETS = 16;
const imageAgent = new http.Agent({ keepAlive: true, maxSockets: IMAGE_SOCKETS });
const HOP_BY_HOP = new Set(["connection", "keep-alive", "transfer-encoding"]);

// Like ses.fetch for an image GET/HEAD, over imageAgent. Aborting signal
// destroys the socket, so the core sees the client leave and cancels the fill.
function fetchImage(target: string, method: string, headers: Headers, signal: AbortSignal): Promise<Response> {
    return new Promise((resolve, reject) => {
        const req = http.request(target, { method, headers: Object.fromEntries(headers), agent: imageAgent, signal });
        req.once("error", reject);
        req.once("response", (res) => {
            const out = new Headers();
            for (const [name, value] of Object.entries(res.headers)) {
                if (value === undefined || HOP_BY_HOP.has(name)) continue;
                for (const v of Array.isArray(value) ? value : [value]) out.append(name, v);
            }
            const status = res.statusCode ?? 502;
            const empty = method === "HEAD" || status === 204 || status === 304;
            if (empty) res.resume();
            // An upstream that dies mid-body (the core aborts a failed image
            // stream) errors this stream, so the renderer never sees a
            // truncated image end cleanly.
            const body = empty ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>);
            resolve(new Response(body, { status, statusText: res.statusMessage, headers: out }));
        });
        req.end();
    });
}

function secureHeaders(source?: HeadersInit): Headers {
    const headers = new Headers(source);
    headers.set("Content-Security-Policy", APP_CONTENT_SECURITY_POLICY);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "no-referrer");
    return headers;
}

function errorResponse(message: string, status: number): Response {
    return new Response(message, {
        status,
        headers: secureHeaders({ "Content-Type": "text/plain; charset=utf-8" }),
    });
}

// Must run before app.whenReady() (Electron requirement).
export function registerCoreScheme(): void {
    protocol.registerSchemesAsPrivileged([
        {
            scheme: CORE_SCHEME,
            privileges: {
                standard: true, // host+path URL parsing → relative URLs and per-origin storage work
                secure: true, // secure context → navigator.clipboard stays available
                supportFetchAPI: true, // renderer fetch() and EventSource
                stream: true, // pass streaming bodies through without buffering (SSE, images)
                corsEnabled: true,
                codeCache: true,
            },
        },
    ]);
}

// Call after app.whenReady(). getPort is read per request so a respawned core
// on a different port is picked up without reinstalling the handler.
export function installCoreProtocol(ses: Session, getPort: () => number | null): void {
    ses.protocol.handle(CORE_SCHEME, async (request) => {
        const url = new URL(request.url);
        if (!isTrustedCoreURL(request.url)) return errorResponse("not found", 404);
        const port = getPort();
        if (port === null) return errorResponse("core unavailable", 503);
        // Strip headers that describe the renderer's request before forwarding;
        // ses.fetch builds its own. An Origin of pixivbiu://core makes ses.fetch
        // treat the loopback request as cross-origin and fail CORS
        // (net::ERR_FAILED) since the core sends no CORS headers. A forwarded
        // Content-Length clashes with the chunked encoding ses.fetch uses for
        // streamed bodies, leaving the core waiting for bytes that never come
        // (POST/PATCH hang forever). App headers like X-PixivBiu-App pass
        // through untouched.
        const headers = new Headers(request.headers);
        for (const name of ["origin", "content-length", "sec-fetch-mode", "sec-fetch-site", "sec-fetch-dest", "sec-fetch-user"]) {
            headers.delete(name);
        }
        try {
            // Electron (≤34 at least) never aborts request.signal when the
            // renderer cancels — a directly returned ses.fetch Response then
            // holds its upstream connection open forever. For SSE that both
            // accumulates dead hub subscriptions in the core and exhausts
            // Chromium's 6-connections-per-host pool, starving later requests.
            // Wrapping the body in our own stream restores cancellation: the
            // consumer's cancel() does fire, and we abort the upstream there.
            // request.signal is wired too for Electron versions that fix it.
            const upstreamCtrl = new AbortController();
            request.signal.addEventListener("abort", () => upstreamCtrl.abort());
            const target = `http://127.0.0.1:${port}${url.pathname}${url.search}`;
            const isImage = IMAGE_PATH.test(url.pathname) && (request.method === "GET" || request.method === "HEAD");
            const upstream = isImage
                ? await fetchImage(target, request.method, headers, upstreamCtrl.signal)
                : await ses.fetch(target, {
                      method: request.method,
                      headers,
                      body: request.body,
                      duplex: "half", // required when body is a ReadableStream
                      signal: upstreamCtrl.signal,
                      bypassCustomProtocolHandlers: true,
                  } as RequestInit); // duplex isn't in lib.dom's RequestInit yet
            const responseHeaders = secureHeaders(upstream.headers);
            if (!upstream.body) {
                return new Response(null, {
                    status: upstream.status,
                    statusText: upstream.statusText,
                    headers: responseHeaders,
                });
            }
            const reader = upstream.body.getReader();
            const body = new ReadableStream({
                async pull(controller) {
                    try {
                        const { done, value } = await reader.read();
                        if (done) controller.close();
                        else controller.enqueue(value);
                    } catch (err) {
                        controller.error(err);
                    }
                },
                cancel() {
                    upstreamCtrl.abort();
                },
            });
            return new Response(body, {
                status: upstream.status,
                statusText: upstream.statusText,
                headers: responseHeaders,
            });
        } catch (err) {
            // Core died mid-flight: a non-ok status lets the SPA's error
            // normalization surface its localized failure state.
            console.error("[core-protocol]", request.method, request.url, err);
            return errorResponse("core unreachable", 502);
        }
    });
}
