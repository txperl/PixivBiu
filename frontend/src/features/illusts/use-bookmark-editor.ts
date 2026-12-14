import { useEffect, useMemo, useRef, useState } from "react";
import type { Restrict } from "./api";
import { registeredBookmarkTags, validBookmarkTags } from "./bookmark-state";
import { type IllustBookmark, useBookmarkDetailQuery } from "./use-illust-bookmark";

type Draft = { restrict: Restrict; tags: string[] };

// How long the editor waits after a change before saving it, so a few quick
// picks become one request.
const SAVE_DELAY_MS = 450;

// The bookmark's visibility and tags as edited: each change saves itself (a
// short debounce, then one request; writes queue behind one in flight), and
// closing the editor saves what is left at once. On an unsaved work the first
// change makes the bookmark. Until the user changes
// something, the draft follows the saved bookmark, so a detail refetch while
// the editor opens still shows the latest state.
export function useBookmarkEditor(bookmark: IllustBookmark) {
    const detail = useBookmarkDetailQuery(bookmark);
    const saved = useMemo(
        () =>
            detail.data
                ? {
                      restrict: detail.data.is_bookmarked ? detail.data.restrict : ("public" as Restrict),
                      tags: registeredBookmarkTags(detail.data),
                  }
                : null,
        [detail.data],
    );
    const [draft, setDraft] = useState<Draft | null>(null);
    // Each change bumps the version; `sent` is the last version handed to a save.
    const [version, setVersion] = useState(0);
    const sent = useRef(0);
    // Counts this editor's landed saves (the field flashes a check on each).
    const [savedCount, setSavedCount] = useState(0);

    const restrict = draft?.restrict ?? saved?.restrict ?? "public";
    const tags = draft?.tags ?? saved?.tags ?? [];
    const ready = saved !== null;
    const valid = validBookmarkTags(tags);

    const latest = useRef({ bookmark, restrict, tags, valid });
    latest.current = { bookmark, restrict, tags, valid };
    const flush = useRef(() => {});
    flush.current = () => {
        if (version <= sent.current) return;
        sent.current = version;
        const now = latest.current;
        if (!now.valid) return;
        void now.bookmark.save(now.restrict, now.tags, true).then((ok) => {
            if (ok) setSavedCount((n) => n + 1);
        });
    };
    useEffect(() => {
        if (version === 0) return;
        const timer = setTimeout(() => flush.current(), SAVE_DELAY_MS);
        return () => clearTimeout(timer);
    }, [version]);
    // Closing the editor saves a change still waiting for its delay.
    useEffect(() => () => flush.current(), []);

    const change = (next: Draft) => {
        if (!ready) return;
        setDraft(next);
        setVersion((v) => v + 1);
    };

    return {
        detail,
        ready,
        restrict,
        tags,
        valid,
        savedCount,
        setRestrict: (next: Restrict) => change({ restrict: next, tags }),
        setTags: (next: string[]) => change({ restrict, tags: next }),
        // Saves the draft now: the footer's Bookmark, or Retry after a failed save.
        saveNow: () => {
            if (!ready || !valid) return;
            sent.current = version;
            void bookmark.save(restrict, tags, true).then((ok) => {
                if (ok) setSavedCount((n) => n + 1);
            });
        },
        remove: () => {
            // A change still waiting would only re-add what is being removed.
            sent.current = version;
            return bookmark.remove(true);
        },
    };
}
