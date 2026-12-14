import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import Avatar from "@/components/avatar";
import PximgImage from "@/components/pximg-image";
import { SIDEBAR_ROW, SIDEBAR_ROW_IDLE } from "@/components/sidebar-item";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLinkItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/features/auth/use-auth";
import { userDetailQueryOptions } from "@/features/users/api";
import { useMessages } from "@/i18n";
import { hueFromId } from "@/lib/format";
import { ExternalLinkIcon } from "@/lib/icons";
import { cn } from "@/lib/utils";

// The sidebar's foot: the signed-in account, laid out as the followed-authors
// list draws a user (32px avatar, name, @handle), in a sidebar row's shape and
// hover. 8px around the avatar on every side, so the 48px row holds it evenly;
// the rows' 10px gap to the text. Its menu holds what concerns the account
// itself; the profile is already in the sidebar (Works).
const ACCOUNT_ROW = "h-12 px-2";
const AVATAR_SIZE = 32;
const AVATAR_CLASS = "size-8 shrink-0 overflow-hidden rounded-full";

function AccountButton() {
    const { status } = useAuth();

    // The sidebar is only ever rendered when authenticated (RootLayout guards
    // unauth users to /login), so we only need the loading skeleton and the
    // signed-in view here.
    if (status === null || !status.authenticated) {
        return (
            // Same box as the button below, so nothing moves when it loads.
            <div className={cn(SIDEBAR_ROW, ACCOUNT_ROW)} aria-busy="true">
                <Skeleton className={AVATAR_CLASS} />
                <div className="space-y-1.5">
                    <Skeleton className="h-3 w-16 rounded" />
                    <Skeleton className="h-2.5 w-24 rounded" />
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
    // @handle; until it lands, or without an avatar, the initial is drawn as
    // every user's is, and the name alone holds the row.
    const profile = useQuery({ ...userDetailQueryOptions(userId ?? 0), enabled: userId != null });
    const user = profile.data?.user;
    const initial = (userName?.trim().slice(0, 1) || "P").toUpperCase();
    const fallback = <Avatar hue={hueFromId(userId ?? 0)} initial={initial} size={AVATAR_SIZE} />;

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <button
                        type="button"
                        aria-label={m.auth_account_menu()}
                        className={cn(SIDEBAR_ROW, SIDEBAR_ROW_IDLE, ACCOUNT_ROW)}
                    />
                }
            >
                <div className={AVATAR_CLASS}>
                    {user ? (
                        <PximgImage
                            src={user.profile_image_urls.medium}
                            alt=""
                            fallback={fallback}
                            className="size-full"
                        />
                    ) : (
                        fallback
                    )}
                </div>
                <div className="min-w-0 flex-1">
                    <div className="truncate text-foreground text-sm">{userName ?? "—"}</div>
                    {user?.account && (
                        <div className="truncate font-mono text-[11px] text-muted-foreground">@{user.account}</div>
                    )}
                </div>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top" sideOffset={8}>
                {userId != null && (
                    <>
                        <DropdownMenuLinkItem
                            href={`https://www.pixiv.net/users/${userId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            closeOnClick
                        >
                            {m.auth_open_on_pixiv()}
                            <HugeiconsIcon icon={ExternalLinkIcon} strokeWidth={1.8} className="ml-auto" />
                        </DropdownMenuLinkItem>
                        <DropdownMenuSeparator />
                    </>
                )}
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
