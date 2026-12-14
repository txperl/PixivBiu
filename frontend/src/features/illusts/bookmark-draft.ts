import { MAX_BOOKMARK_TAGS, normalizeBookmarkTags } from "./bookmark-state";

// The bookmark editor keeps the picked tags as a list; its field only searches
// the suggestions and adds new tags. Whitespace separates tags, as on Pixiv (a
// tag can't contain any), so typing or pasting a space commits a word.

/** Adds tags after the picked ones, without repeats, up to the tag limit. */
export function addTags(tags: readonly string[], added: readonly string[]): string[] {
    return normalizeBookmarkTags([...tags, ...added]).slice(0, Math.max(tags.length, MAX_BOOKMARK_TAGS));
}

/**
 * The field after typing: each word followed by whitespace is added, and the
 * last word (still being typed) stays in the field.
 */
export function commitTyped(tags: readonly string[], text: string): { tags: string[]; query: string } {
    const words = text.split(/\s+/u);
    const query = words.pop() ?? "";
    return { tags: addTags(tags, words), query };
}

/** Picks a tag, or unpicks it if it is already picked. */
export function toggleTag(tags: readonly string[], tag: string): string[] {
    return tags.includes(tag) ? tags.filter((t) => t !== tag) : addTags(tags, [tag]);
}

/** Whether a tag name matches what is typed (case-insensitive substring). */
export function matchesQuery(name: string, query: string): boolean {
    return !query || name.toLocaleLowerCase().includes(query.toLocaleLowerCase());
}

/** Whether two tag lists hold the same tags, in any order. */
export function sameTags(a: readonly string[], b: readonly string[]): boolean {
    if (a.length !== b.length) return false;
    const set = new Set(a);
    return b.every((tag) => set.has(tag));
}
