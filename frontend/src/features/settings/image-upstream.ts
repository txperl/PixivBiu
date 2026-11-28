// Presets for the image.upstream setting. The backend accepts any valid
// http(s) base URL and knows nothing about these; they only drive the
// Settings picker. "" is the official Pixiv CDN (no mirror).
export const IMAGE_UPSTREAM_OFFICIAL = "";

// Public mirrors that proxy i.pximg.net paths 1:1. Third-party services can
// go away or change; the custom option and the backend fallback to the
// official CDN cover that.
export const IMAGE_UPSTREAM_MIRRORS = ["https://i.pixiv.re"] as const;

// Normalizes a saved value for preset matching (case, trailing slash).
function normalize(value: string): string {
    return value.trim().replace(/\/+$/, "").toLowerCase();
}

// Returns the preset a saved value corresponds to, or null for a custom URL.
export function matchImageUpstreamPreset(value: string): string | null {
    const v = normalize(value);
    if (v === "" || v === "https://i.pximg.net") return IMAGE_UPSTREAM_OFFICIAL;
    return IMAGE_UPSTREAM_MIRRORS.find((preset) => preset === v) ?? null;
}
