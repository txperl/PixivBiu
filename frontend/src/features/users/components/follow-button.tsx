import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import PillButton, { pillButtonVariants } from "@/components/pill-button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { usePatchCachedAuthorFollow } from "@/features/illusts/use-patch-cached-illust";
import { addFollow, deleteFollow } from "@/features/users/api";
import { useMessages } from "@/i18n";
import { useApiErrorMessage } from "@/lib/api";
import { refreshToFirstPage } from "@/lib/query/offset-infinite-query-options";
import { useInvalidateIllustLists } from "@/lib/query/use-invalidate-illust-lists";
import { usePropSyncedState } from "@/lib/use-prop-synced-state";
import { cn } from "@/lib/utils";

type FollowButtonProps = {
    userId: number;
    initialIsFollowed: boolean | null;
    className?: string;
};

function FollowButton({ userId, initialIsFollowed, className }: FollowButtonProps) {
    const m = useMessages();
    const resolveApiError = useApiErrorMessage();
    // Refresh cached lists after a successful toggle so a return-visit re-seeds the
    // embedded is_followed state (user-following / search-user lists); the in-view
    // button is already covered by local state below.
    const invalidateIllustLists = useInvalidateIllustLists();
    const patchAuthorFollow = usePatchCachedAuthorFollow();
    const queryClient = useQueryClient();
    const [pending, setPending] = useState(false);
    // Seeded from the prop, but re-adopts it when the backing query revalidates (a return-visit
    // re-seeds is_followed from a fresh refetch); the optimistic value wins while pending.
    const [followed, setFollowed] = usePropSyncedState(initialIsFollowed, pending);
    const [errorTitle, setErrorTitle] = useState<string | null>(null);

    // null means Pixiv didn't tell us (e.g., the viewer is the user themselves);
    // disable the action rather than guess.
    if (followed === null) {
        return (
            <span
                className={cn(
                    pillButtonVariants({ tone: "quiet" }),
                    "pointer-events-none select-none text-muted-foreground/70",
                    className,
                )}
            >
                —
            </span>
        );
    }

    const onClick = async () => {
        if (pending) return;
        const next = !followed;
        setFollowed(next);
        setPending(true);
        setErrorTitle(null);
        const { error } = next ? await addFollow(userId) : await deleteFollow(userId);
        if (error) {
            setFollowed(!next);
            setErrorTitle(resolveApiError(error));
        } else {
            invalidateIllustLists();
            patchAuthorFollow(userId, next);
            // Following/unfollowing changes which works the following feed holds.
            refreshToFirstPage(queryClient, ["following-infinite"]);
        }
        setPending(false);
    };

    const button = (
        <PillButton
            onClick={onClick}
            disabled={pending}
            aria-pressed={followed}
            // Outlined while not following, filled once following; hovering a follow
            // offers to undo it.
            tone={followed ? "filled" : "outline"}
            className={cn(
                "group/follow select-none",
                followed && "hover:bg-destructive/10 hover:text-destructive",
                errorTitle && "ring-1 ring-destructive/40",
                className,
            )}
        >
            {followed ? (
                <>
                    <span className="group-hover/follow:hidden">{m.user_follow_followed()}</span>
                    <span className="hidden group-hover/follow:inline">{m.user_follow_unfollow()}</span>
                </>
            ) : (
                m.user_follow_action()
            )}
        </PillButton>
    );

    if (!errorTitle) return button;
    return (
        <Tooltip>
            <TooltipTrigger render={button} />
            <TooltipContent>{errorTitle}</TooltipContent>
        </Tooltip>
    );
}

export default FollowButton;
