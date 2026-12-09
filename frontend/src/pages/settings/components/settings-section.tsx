import type { ReactNode } from "react";
import { SCROLL_OFFSET } from "@/features/settings";

// A settings section: its title above its content. Every section, the About
// card and the Advanced groups included, opens the same way, and the nav
// (which keys off data-section-id) jumps to it.
export function SettingsSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
    return (
        <section
            id={`section-${id}`}
            data-section-id={id}
            aria-labelledby={`section-${id}-title`}
            className="flex flex-col gap-3"
            style={{ scrollMarginTop: SCROLL_OFFSET }}
        >
            <h2 id={`section-${id}-title`} className="m-0 px-1 font-semibold text-base text-foreground">
                {title}
            </h2>
            {children}
        </section>
    );
}
