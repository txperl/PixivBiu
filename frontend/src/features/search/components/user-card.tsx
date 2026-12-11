import Avatar from "@/components/avatar";
import PximgImage from "@/components/pximg-image";
import type { UserPreview } from "@/features/search/api";
import IllustPlaceholderArt from "@/features/search/components/illust-placeholder-art";
import FollowButton from "@/features/users/components/follow-button";
import UserLink from "@/features/users/components/user-link";
import { useMessages } from "@/i18n";
import { hueFromId } from "@/lib/format";

// Every card keeps all three slots, so cards in a row match whatever the
// author has posted; a slot without a work is a muted tile.
const THUMB_SLOTS = 3;

type UserCardProps = {
    preview: UserPreview;
};

function UserCard({ preview }: UserCardProps) {
    const m = useMessages();
    const { user, illusts } = preview;
    const thumbs = illusts.slice(0, THUMB_SLOTS);

    return (
        <div className="rounded-2xl bg-card p-4 transition-colors hover:bg-muted/40">
            <div className="flex items-center gap-3">
                <UserLink userId={user.id} className="flex min-w-0 flex-1 items-center gap-3">
                    <PximgImage
                        src={user.profile_image_urls.medium}
                        alt={user.name}
                        fallback={<Avatar hue={hueFromId(user.id)} initial={user.name[0] ?? "?"} size={48} />}
                        className="size-12 shrink-0 rounded-full object-cover ring-2 ring-background/80"
                    />
                    <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-foreground text-sm hover:underline">{user.name}</div>
                        <div className="truncate font-mono text-[11px] text-muted-foreground">@{user.account}</div>
                    </div>
                </UserLink>
                <FollowButton userId={user.id} initialIsFollowed={user.is_followed} />
            </div>

            <div className="relative mt-3 grid grid-cols-3 gap-1.5">
                {Array.from({ length: THUMB_SLOTS }, (_, slot) => {
                    const il = thumbs[slot];
                    return il ? (
                        <PximgImage
                            key={il.id}
                            src={il.image_urls.square_medium}
                            alt={il.title}
                            fallback={<IllustPlaceholderArt hue={hueFromId(il.id)} ratio="1/1" rounded={8} />}
                            className="aspect-square w-full rounded-lg object-cover"
                        />
                    ) : (
                        // biome-ignore lint/suspicious/noArrayIndexKey: empty slots are positional
                        <div key={`empty-${slot}`} className="aspect-square w-full rounded-lg bg-muted/60" />
                    );
                })}
                {thumbs.length === 0 && (
                    <div className="absolute inset-0 grid place-items-center text-muted-foreground text-xs">
                        {m.search_user_no_works()}
                    </div>
                )}
            </div>
        </div>
    );
}

export default UserCard;
