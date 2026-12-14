import { describe, expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import type { BookmarkDetail, Restrict } from "../src/features/illusts/api";
import { addTags, commitTyped, matchesQuery, sameTags, toggleTag } from "../src/features/illusts/bookmark-draft";
import {
    bookmarkEditorEngaged,
    bookmarkEditorNavigationIdentity,
    bookmarkRevisionKey,
    invalidateBookmarkMembership,
    normalizeBookmarkTags,
    registeredBookmarkTags,
    validBookmarkTags,
} from "../src/features/illusts/bookmark-state";

const detail = (restrict: Restrict, names: string[]): BookmarkDetail => ({
    is_bookmarked: true,
    restrict,
    tags: names.map((name) => ({ name, is_registered: true })),
});

describe("bookmark tag drafts", () => {
    test("typing commits each word ended by whitespace and keeps the last in the field", () => {
        expect(commitTyped([], "夜景")).toEqual({ tags: [], query: "夜景" });
        expect(commitTyped([], "夜景 ")).toEqual({ tags: ["夜景"], query: "" });
        expect(commitTyped(["夜景"], "星空　海  夜景 猫")).toEqual({ tags: ["夜景", "星空", "海"], query: "猫" });
        expect(commitTyped(["夜景"], "   ")).toEqual({ tags: ["夜景"], query: "" });
    });
    test("picks and unpicks tags without repeats", () => {
        expect(toggleTag([], "夜景")).toEqual(["夜景"]);
        expect(toggleTag(["夜景", "星空"], "夜景")).toEqual(["星空"]);
        expect(addTags(["夜景"], ["夜景", " 星空 "])).toEqual(["夜景", "星空"]);
    });
    test("filters suggestions by what is typed, ignoring case", () => {
        expect(matchesQuery("Landscape", "scape")).toBe(true);
        expect(matchesQuery("Landscape", "SCAPE")).toBe(true);
        expect(matchesQuery("夜景", "星")).toBe(false);
        expect(matchesQuery("夜景", "")).toBe(true);
    });
    test("compares tag sets in any order and stops adding at the limit", () => {
        expect(sameTags(["a", "b"], ["b", "a"])).toBe(true);
        expect(sameTags(["a"], ["a", "b"])).toBe(false);
        const nine = Array.from({ length: 9 }, (_, i) => `t${i}`);
        expect(addTags(nine, ["x", "y"])).toEqual([...nine, "x"]);
        expect(toggleTag([...nine, "x"], "y")).toHaveLength(10);
        expect(commitTyped([...nine, "x"], "y z").tags).toHaveLength(10);
        expect(validBookmarkTags([...nine, "x"])).toBe(true);
        expect(validBookmarkTags([...nine, "x", "y"])).toBe(false);
    });
});

describe("bookmark contracts", () => {
    test("uses only registered tags, and none for an unsaved work", () => {
        const saved = detail("private", ["猫"]);
        saved.tags.push({ name: "suggestion", is_registered: false });
        expect(registeredBookmarkTags(saved)).toEqual(["猫"]);
        const unsaved = { ...saved, is_bookmarked: false };
        expect(registeredBookmarkTags(unsaved)).toEqual([]);
        expect(registeredBookmarkTags(undefined)).toEqual([]);
    });
    test("viewer edits stay open through first-page resets and equivalent URLs", () => {
        const before = bookmarkEditorNavigationIdentity(42, "/user/123", "?tab=bookmarks&tag=猫&page=3&illust=42");
        const reset = bookmarkEditorNavigationIdentity(42, "/user/123", "?tab=bookmarks&tag=猫&illust=42");
        const reordered = bookmarkEditorNavigationIdentity(42, "/user/123", "?illust=42&tag=猫&tab=bookmarks");
        expect(before).toBe(reset);
        expect(reset).toBe(reordered);
    });
    test("work, route, and filter changes still close editors; card pagination remains distinct", () => {
        const identity = (path: string, search: string) => bookmarkEditorNavigationIdentity(42, path, search);
        const viewer = identity("/user/123", "?tab=bookmarks&illust=42");
        expect(identity("/user/123", "?tab=bookmarks&illust=43")).not.toBe(viewer);
        expect(identity("/user/123", "?tab=bookmarks")).not.toBe(viewer);
        expect(identity("/search/猫", "?tab=bookmarks&illust=42")).not.toBe(viewer);
        expect(identity("/user/123", "?tab=bookmarks_private&illust=42")).not.toBe(viewer);
        expect(identity("/user/123", "?tab=bookmarks&tag=猫&illust=42")).not.toBe(viewer);
        expect(identity("/user/123", "?tab=bookmarks&page=2")).not.toBe(identity("/user/123", "?tab=bookmarks"));
        expect(identity("/user/123", "?tab=bookmarks&page=2&illust=43")).not.toBe(
            identity("/user/123", "?tab=bookmarks&illust=43"),
        );
    });
    test("only an open or failed bookmark control needs navigation resets", () => {
        const idle = { popoverOpen: false, editorOpen: false, quickEditorOpen: false, errorTitle: null };
        expect(bookmarkEditorEngaged(idle)).toBe(false);
        expect(bookmarkEditorEngaged({ ...idle, popoverOpen: true })).toBe(true);
        expect(bookmarkEditorEngaged({ ...idle, editorOpen: true })).toBe(true);
        expect(bookmarkEditorEngaged({ ...idle, quickEditorOpen: true })).toBe(true);
        expect(bookmarkEditorEngaged({ ...idle, errorTitle: "" })).toBe(true);
    });
    test("normalization preserves spelling and rejects lossy input", () => {
        expect(normalizeBookmarkTags([" 猫 ", "猫", "", "Case", "case", "花&鳥/+ "])).toEqual([
            "猫",
            "Case",
            "case",
            "花&鳥/+",
        ]);
        expect(validBookmarkTags(["中 文"])).toBe(false);
        expect(validBookmarkTags(["中\u3000文"])).toBe(false);
        expect(validBookmarkTags(Array.from({ length: 11 }, (_, i) => String(i)))).toBe(false);
    });
    test("only changed memberships discard their cursor chain", () => {
        const client = new QueryClient();
        const keys = [
            bookmarkRevisionKey(123, "public", ""),
            bookmarkRevisionKey(123, "private", ""),
            bookmarkRevisionKey(123, "public", "A"),
            bookmarkRevisionKey(123, "private", "B"),
            bookmarkRevisionKey(123, "public", "B"),
            bookmarkRevisionKey(123, "private", "A"),
            bookmarkRevisionKey(456, "public", ""),
        ];
        for (const key of keys) client.setQueryData(key, 0);
        invalidateBookmarkMembership(client, 123, detail("public", ["A"]), detail("private", ["B"]));
        expect(keys.map((key) => client.getQueryData(key))).toEqual([1, 1, 1, 1, 0, 0, 0]);
        client.clear();
    });
    test("removing the last tag refreshes that category but keeps all-bookmarks pagination", () => {
        const client = new QueryClient();
        const all = bookmarkRevisionKey(123, "public", "");
        const selected = bookmarkRevisionKey(123, "public", "A");
        client.setQueryData(all, 0);
        client.setQueryData(selected, 0);
        invalidateBookmarkMembership(client, 123, detail("public", ["A"]), detail("public", []));
        expect(client.getQueryData(all)).toBe(0);
        expect(client.getQueryData(selected)).toBe(1);
        client.clear();
    });
});
