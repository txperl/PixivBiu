import { Wordmark } from "@/components/brand";
import { AccountButton } from "@/features/auth";
import Nav from "./nav";

function RootSidebar() {
    return (
        // The wordmark sits 24px from the top in the browser; on the macOS
        // frameless shell it drops below the traffic lights (--traffic-lights-inset,
        // desktop.css). Empty space drags the desktop window; the sidebar's own
        // controls opt out in desktop.css. The marker also enables dragging on Windows.
        <aside
            data-window-sidebar=""
            className="app-drag flex h-full flex-col bg-sidebar px-3 pt-[max(1rem,var(--traffic-lights-inset,0px))] pb-3"
        >
            <div className="px-3 pt-2">
                <Wordmark className="text-[21px] text-foreground" />
            </div>

            <Nav />

            <div className="min-h-4 flex-1" />

            <AccountButton />
        </aside>
    );
}

export default RootSidebar;
