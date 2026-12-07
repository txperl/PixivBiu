import type { MouseEvent, ReactNode } from "react";
import { useAppNavigate } from "@/lib/app-navigate";
import { cn } from "@/lib/utils";

type UserLinkProps = {
    userId: number;
    className?: string;
    children: ReactNode;
};

// A plain anchor plus the stable app-level navigate, not react-router's <Link>:
// <Link> reads the current location, so every card's author link (150–600 per page)
// re-rendered on each URL change, including opening and closing the viewer.
function UserLink({ userId, className, children }: UserLinkProps) {
    const navigate = useAppNavigate();
    const href = `/user/${userId}`;
    const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
        e.stopPropagation();
        // Leave modified clicks (new tab/window) to the browser, as <Link> does.
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        void navigate(href);
    };
    return (
        <a href={href} onClick={onClick} className={cn("hover:text-foreground", className)}>
            {children}
        </a>
    );
}

export default UserLink;
