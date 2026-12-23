import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useAuth } from "@/features/auth";
import { followingInfiniteQueryOptions, type Illust } from "@/features/illusts/api";
import { rankingQueryOptions } from "@/features/ranking/api";
import { userBookmarksQueryOptions, userFollowingQueryOptions } from "@/features/users/api";
import type { ScheduleSourceType } from "./api";

const PREVIEW_COUNT = 3;

const covers = (illusts: Illust[] | undefined) =>
    (illusts ?? []).slice(0, PREVIEW_COUNT).map((illust) => illust.image_urls.square_medium);

/**
 * A glance at what each source holds now: its latest works, or the faces of
 * authors followed. The queries are the ones their own pages use, so the cache
 * is shared; a source that fails to load simply has no pictures.
 */
export function useSourcePreviews(): Record<ScheduleSourceType, string[]> {
    const userId = useAuth().status?.user_id ?? 0;
    const signedIn = userId > 0;
    const following = useInfiniteQuery(followingInfiniteQueryOptions({ restrict: "public" }));
    const bookmarks = useQuery({ ...userBookmarksQueryOptions({ userId, restrict: "public" }), enabled: signedIn });
    const ranking = useQuery(rankingQueryOptions({ mode: "day", offset: 0 }));
    const authors = useQuery({ ...userFollowingQueryOptions({ userId, offset: 0 }), enabled: signedIn });
    return {
        following: covers(following.data?.pages[0]?.illusts),
        bookmarks: covers(bookmarks.data?.illusts),
        ranking: covers(ranking.data?.illusts),
        user: (authors.data?.user_previews ?? [])
            .slice(0, PREVIEW_COUNT)
            .map((preview) => preview.user.profile_image_urls.medium),
    };
}
