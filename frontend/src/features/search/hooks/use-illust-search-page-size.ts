import { useQuery } from "@tanstack/react-query";
import { SEARCH_PAGE_SIZE } from "@/features/search/api";
import { configQueryOptions } from "@/features/settings/api";

// Mirrors the backend default for search.sample.pages (internal/config/config.go).
// Used when the config can't be read or the value is missing/invalid.
export const DEFAULT_SEARCH_SAMPLE_PAGES = 5;

function readSamplePages(effective: unknown): number {
    const search = (effective as { search?: { sample?: { pages?: unknown } } } | undefined)?.search;
    const pages = search?.sample?.pages;
    return typeof pages === "number" && pages >= 1 ? Math.floor(pages) : DEFAULT_SEARCH_SAMPLE_PAGES;
}

// Every illust search sort pages in windows of SEARCH_PAGE_SIZE * sample.pages,
// matching how many upstream pages the backend fetches per response, so the
// frontend's offset stepping lines up with the server's windows. Reads the live
// config so a settings change re-sizes the window. The size keys the search cache,
// so wait for `ready` before searching: a guessed size would file the backend's
// window under the wrong key.
// Pass `enabled: false` to skip the fetch when the illust tab isn't active.
export function useIllustSearchPageSize(enabled = true): { pageSize: number; ready: boolean } {
    const { data, isError } = useQuery({ ...configQueryOptions(), enabled });
    return {
        pageSize: SEARCH_PAGE_SIZE * readSamplePages(data?.effective),
        ready: data !== undefined || isError,
    };
}
