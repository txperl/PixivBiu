// Pixiv's inline codes are part of the comment text. Their IDs have a
// separate namespace from large stamps (both catalogs contain e.g. 304).
export const emojis = new Map<string, number>([
    ["normal", 101],
    ["surprise", 102],
    ["serious", 103],
    ["heaven", 104],
    ["happy", 105],
    ["excited", 106],
    ["sing", 107],
    ["cry", 108],
    ["normal2", 201],
    ["shame2", 202],
    ["love2", 203],
    ["interesting2", 204],
    ["blush2", 205],
    ["fire2", 206],
    ["angry2", 207],
    ["shine2", 208],
    ["panic2", 209],
    ["normal3", 301],
    ["satisfaction3", 302],
    ["surprise3", 303],
    ["smile3", 304],
    ["shock3", 305],
    ["gaze3", 306],
    ["wink3", 307],
    ["happy3", 308],
    ["excited3", 309],
    ["love3", 310],
    ["normal4", 401],
    ["surprise4", 402],
    ["serious4", 403],
    ["love4", 404],
    ["shine4", 405],
    ["sweat4", 406],
    ["shame4", 407],
    ["sleep4", 408],
    ["heart", 501],
    ["teardrop", 502],
    ["star", 503],
]);

export function commentParts(text: string) {
    const parts: (string | { id: number; code: string; offset: number })[] = [];
    let start = 0;
    for (const match of text.matchAll(/\(([a-z0-9]+)\)|:([a-z0-9]+):/g)) {
        const id = emojis.get(match[1] ?? match[2]);
        if (!id) continue;
        if (start < match.index) parts.push(text.slice(start, match.index));
        parts.push({ id, code: match[0], offset: match.index });
        start = match.index + match[0].length;
    }
    if (start < text.length) parts.push(text.slice(start));
    return parts;
}
