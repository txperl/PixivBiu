// Go time.Duration strings ("1m30s", "250ms") ↔ milliseconds, for duration
// fields picked from presets. The backend parses with time.ParseDuration, so
// any value written here must stay in that format.

const UNIT_MS: Record<string, number> = {
    ns: 1e-6,
    us: 1e-3,
    µs: 1e-3,
    ms: 1,
    s: 1000,
    m: 60_000,
    h: 3_600_000,
};

// Parses a Go duration string to milliseconds; null if it isn't one.
export function parseDuration(value: string): number | null {
    const s = value.trim();
    if (s === "0") return 0;
    const re = /(\d+(?:\.\d+)?)(ns|us|µs|ms|s|m|h)/gy;
    let total = 0;
    let end = 0;
    for (let match = re.exec(s); match; match = re.exec(s)) {
        total += Number(match[1]) * UNIT_MS[match[2]];
        end = re.lastIndex;
    }
    return end > 0 && end === s.length ? total : null;
}

// Formats milliseconds as the shortest Go duration string ("1m30s", "500ms").
export function formatDuration(ms: number): string {
    if (ms === 0) return "0s";
    if (ms % 1000 !== 0) return `${ms}ms`;
    let rest = ms / 1000;
    const h = Math.floor(rest / 3600);
    rest -= h * 3600;
    const m = Math.floor(rest / 60);
    const s = rest - m * 60;
    return `${h ? `${h}h` : ""}${m ? `${m}m` : ""}${s ? `${s}s` : ""}`;
}

// The one spelling a duration value is compared and offered in, so "60s" and
// "1m" are the same choice. A value that doesn't parse is kept as is.
export function canonicalDuration(value: string): string {
    const ms = parseDuration(value);
    return ms === null ? value : formatDuration(ms);
}
