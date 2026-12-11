// Searching what is already on screen stamps the navigation with the time, so the results
// page can dim what it shows until the refetch the user asked for lands, while other
// refetches (a cached keyword revalidating, lists reconciling after a bookmark) stay quiet.
export type SearchRefreshState = { refreshedAt: number };

export function readRefreshedAt(state: unknown): number | undefined {
    const at = (state as Partial<SearchRefreshState> | null)?.refreshedAt;
    return typeof at === "number" ? at : undefined;
}
