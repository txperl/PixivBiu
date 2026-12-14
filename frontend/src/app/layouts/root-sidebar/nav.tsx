import type { IconSvgElement } from "@hugeicons/react";
import { HugeiconsIcon } from "@hugeicons/react";
import type { MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useKeepAliveControl } from "@/app/keep-alive/keep-alive-outlet";
import { useSectionUrl } from "@/app/layouts/section-memory";
import { isAtSectionRoot, type SectionId, sectionDefaultUrl, sectionOf } from "@/app/sections";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/features/auth";
import { useDownloadCounts } from "@/features/downloads";
import { useUpdate } from "@/features/system";
import { useMessages } from "@/i18n";
import {
    DownloadIcon,
    FollowIcon,
    HeartIcon,
    HomeIcon,
    ImageIcon,
    RankIcon,
    SearchIcon,
    SettingsIcon,
} from "@/lib/icons";
import { useRefreshPage } from "@/lib/page-refresh";
import { isAppScrolledToTop, scrollAppToTop } from "@/lib/scroll";
import { cn } from "@/lib/utils";

type NavItemDef = {
    id: SectionId;
    label: string;
    icon: IconSvgElement;
    count?: number;
    badge?: number;
    // A small status dot (e.g. "update available"), shown when no numeric badge.
    dot?: boolean;
};

type NavGroupDef = {
    id: string;
    label: string;
    items: NavItemDef[];
};

function ItemBody({ item }: { item: NavItemDef }) {
    return (
        <>
            <HugeiconsIcon icon={item.icon} size={18} strokeWidth={1.5} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.badge !== undefined && <Badge variant="destructive">{item.badge}</Badge>}
            {item.badge === undefined && item.dot && (
                <span aria-hidden className="size-1.5 rounded-full bg-destructive" />
            )}
            {item.count !== undefined && (
                <span className="font-mono text-[11px] text-muted-foreground">{item.count}</span>
            )}
        </>
    );
}

const baseClass =
    "flex h-[38px] w-full cursor-pointer items-center gap-2.5 rounded-xl px-3.5 text-left text-sm outline-none transition-colors duration-150 ease-standard focus-visible:ring-3 focus-visible:ring-ring/50";
const activeClass = "bg-secondary font-medium text-secondary-foreground";
// Hover stays a tint, so it never reads as the current section.
const inactiveClass = "text-muted-foreground hover:bg-foreground/5 hover:text-foreground";
const disabledClass = "text-muted-foreground/60 cursor-not-allowed";

type NavItemProps = {
    item: NavItemDef;
    active: boolean;
    selfUserId: number | null | undefined;
};

// Links to the section's last visited URL. Clicking the active item steps back toward a
// fresh view, one level per click: to the section's landing view, then to its top, then
// refreshes it (the page's own refresh, if it registered one). Handled here rather than
// by navigating to the same URL, which would push a duplicate history entry.
function NavItem({ item, active, selfUserId }: NavItemProps) {
    const to = useSectionUrl(item.id, selfUserId);
    const location = useLocation();
    const navigate = useNavigate();
    const { requestScrollReset } = useKeepAliveControl();
    const refreshPage = useRefreshPage();

    if (!to) {
        return (
            <button type="button" disabled className={cn(baseClass, disabledClass)} aria-disabled="true">
                <ItemBody item={item} />
            </button>
        );
    }

    const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
        if (!active || e.button !== 0 || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        if (isAtSectionRoot(item.id, location, selfUserId)) {
            if (isAppScrolledToTop()) refreshPage();
            else scrollAppToTop();
            return;
        }
        const landing = sectionDefaultUrl(item.id, selfUserId);
        if (!landing) return;
        requestScrollReset();
        navigate(landing);
    };

    return (
        <Link
            to={to}
            onClick={handleClick}
            aria-current={active ? "page" : undefined}
            className={cn(baseClass, active ? activeClass : inactiveClass)}
        >
            <ItemBody item={item} />
        </Link>
    );
}

function Nav() {
    const m = useMessages();
    const { status } = useAuth();
    const { activeCount } = useDownloadCounts();
    const { updateAvailable } = useUpdate();
    const location = useLocation();

    const selfUserId = status?.authenticated ? status.user_id : null;
    const activeSection = sectionOf(location, selfUserId);

    const browseGroup: NavGroupDef = {
        id: "browse",
        label: m.nav_group_browse(),
        items: [
            { id: "home", label: m.nav_home(), icon: HomeIcon },
            { id: "search", label: m.nav_search(), icon: SearchIcon },
            { id: "rank", label: m.nav_ranking(), icon: RankIcon },
        ],
    };

    const settingsItem: NavItemDef = {
        id: "settings",
        label: m.nav_settings(),
        icon: SettingsIcon,
        dot: updateAvailable,
    };

    const personalItems: NavItemDef[] = [
        {
            id: "bookmark",
            label: m.nav_bookmarks(),
            icon: HeartIcon,
        },
        {
            id: "follow",
            label: m.nav_following(),
            icon: FollowIcon,
        },
        {
            id: "self",
            label: m.nav_works(),
            icon: ImageIcon,
        },
    ];

    const downloadsItem: NavItemDef = {
        id: "dl",
        label: m.nav_downloads(),
        icon: DownloadIcon,
        badge: activeCount > 0 ? activeCount : undefined,
    };

    const groups: NavGroupDef[] = [
        browseGroup,
        { id: "personal", label: m.nav_group_personal(), items: personalItems },
        { id: "app", label: m.nav_group_app(), items: [downloadsItem, settingsItem] },
    ];

    return (
        <nav className="mt-7 flex flex-col gap-[23px]">
            {groups.map((g) => (
                <div key={g.id} className="flex flex-col gap-1">
                    <div className="mb-1.5 pl-4 font-medium text-[11px] text-outline tracking-[0.06em]">{g.label}</div>
                    {g.items.map((item) => (
                        <NavItem key={item.id} item={item} active={item.id === activeSection} selfUserId={selfUserId} />
                    ))}
                </div>
            ))}
        </nav>
    );
}

export default Nav;
