import { type ComponentType, lazy, type ReactNode, Suspense } from "react";
import { Navigate, type RouteObject } from "react-router";
import type { KeepAliveHandle } from "@/app/keep-alive/instance-key";
import LeapyLoading from "@/components/series-leapy/leapy-loading";
import Home from "@/pages/home";
import MeRedirect from "@/pages/me/me-redirect";
import SearchPage from "@/pages/search";

const uncached: KeepAliveHandle = { keepAlive: false };

// Home and Search are the landing pages and stay in the boot chunk. The others load
// on demand so the boot chunk parses and compiles faster; preloadLazyPages fetches
// them once the app is idle, so the first visit rarely waits.
const pageLoaders = {
    downloads: () => import("@/pages/downloads"),
    ranking: () => import("@/pages/ranking"),
    schedules: () => import("@/pages/schedules"),
    settings: () => import("@/pages/settings"),
    user: () => import("@/pages/user"),
} satisfies Record<string, () => Promise<{ default: ComponentType }>>;

const DownloadsPage = lazy(pageLoaders.downloads);
const RankingPage = lazy(pageLoaders.ranking);
const SchedulesPage = lazy(pageLoaders.schedules);
const SettingsPage = lazy(pageLoaders.settings);
const UserPage = lazy(pageLoaders.user);

export function preloadLazyPages() {
    for (const load of Object.values(pageLoaders)) void load();
}

function PageSuspense({ children }: { children: ReactNode }) {
    return (
        <Suspense
            fallback={
                <div className="flex justify-center py-20 text-muted-foreground/70">
                    <LeapyLoading size={18} />
                </div>
            }
        >
            {children}
        </Suspense>
    );
}

// Pages under the authenticated layout. The data router only mounts RootLayout at
// "/*"; KeepAliveOutlet renders these per kept-alive instance with that instance's
// own frozen location (see app/keep-alive).
export const appRoutes: RouteObject[] = [
    { index: true, element: <Home /> },
    { path: "search", element: <SearchPage /> },
    { path: "search/:keyword", element: <SearchPage /> },
    {
        path: "ranking",
        element: (
            <PageSuspense>
                <RankingPage />
            </PageSuspense>
        ),
    },
    {
        path: "user/:id",
        element: (
            <PageSuspense>
                <UserPage />
            </PageSuspense>
        ),
    },
    { path: "me/:tab?", element: <MeRedirect />, handle: uncached },
    {
        path: "downloads",
        element: (
            <PageSuspense>
                <DownloadsPage />
            </PageSuspense>
        ),
    },
    {
        path: "schedules",
        element: (
            <PageSuspense>
                <SchedulesPage />
            </PageSuspense>
        ),
    },
    {
        path: "settings",
        element: (
            <PageSuspense>
                <SettingsPage />
            </PageSuspense>
        ),
    },
    { path: "*", element: <Navigate to="/" replace />, handle: uncached },
];
