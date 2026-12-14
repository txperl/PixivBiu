import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import PximgImage from "@/components/pximg-image";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/features/auth/use-auth";
import { userDetailQueryOptions } from "@/features/users/api";
import { useMessages } from "@/i18n";
import { MenuOpenIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";

// The sidebar's foot: a card for the signed-in account on its own surface
// (sidebar-card). The 28px avatar sits 10px in from every edge.
const PANEL_CLASS = "flex h-12 w-full items-center gap-2.5 rounded-[14px] bg-sidebar-card px-2.5";

function AccountButton() {
    const { status } = useAuth();

    // The sidebar is only ever rendered when authenticated (RootLayout guards
    // unauth users to /login), so we only need the loading skeleton and the
    // signed-in view here.
    if (status === null || !status.authenticated) {
        return (
            // Same box as the button below, so nothing moves when it loads.
            <div className={PANEL_CLASS} aria-busy="true">
                <Skeleton className="size-7 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-1">
                    <Skeleton className="h-3 w-16 rounded" />
                    <Skeleton className="h-2.5 w-20 rounded" />
                </div>
            </div>
        );
    }

    return <AccountMenu userId={status.user_id ?? null} userName={status.user_name ?? null} />;
}

function AccountMenu({ userId, userName }: { userId: number | null; userName: string | null }) {
    const m = useMessages();
    const { pending, logout } = useAuth();
    // The profile (shared with the user page's cache) adds the Pixiv avatar and
    // @handle; until it lands, the initial and the name alone hold the card.
    const profile = useQuery({ ...userDetailQueryOptions(userId ?? 0), enabled: userId != null });
    const user = profile.data?.user;
    const initial = (userName?.trim().slice(0, 1) || "P").toUpperCase();
    const letter = (
        <div className="flex size-full items-center justify-center bg-secondary font-semibold text-secondary-foreground text-xs">
            {initial}
        </div>
    );

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <button
                        type="button"
                        aria-label={m.auth_account_menu()}
                        className={cn(
                            PANEL_CLASS,
                            "cursor-pointer text-left outline-none transition-colors duration-150 ease-standard hover:bg-sidebar-card-hover focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-sidebar-card-hover",
                        )}
                    />
                }
            >
                <div className="size-7 shrink-0 overflow-hidden rounded-full">
                    {user ? (
                        <PximgImage
                            src={user.profile_image_urls.medium}
                            alt=""
                            fallback={letter}
                            className="size-full"
                        />
                    ) : (
                        letter
                    )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col">
                    <div className="truncate font-medium text-[13px] text-foreground leading-4">{userName ?? "—"}</div>
                    {user?.account && (
                        <div className="truncate text-[11px] text-outline leading-[14px]">@{user.account}</div>
                    )}
                </div>
                {/* The selects' mark: this card opens a menu. */}
                <HugeiconsIcon icon={MenuOpenIcon} size={14} strokeWidth={1.8} className="shrink-0 text-outline" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="top" sideOffset={8}>
                <DropdownMenuItem
                    variant="destructive"
                    onClick={() => {
                        void logout();
                    }}
                    disabled={pending}
                >
                    {m.auth_logout()}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export default AccountButton;
