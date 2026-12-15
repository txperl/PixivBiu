import { useMessages } from "@/i18n";
import { ITEM_DEFS } from "./items";
import { useActivityBar } from "./use-activity-bar";

// The open item's panel. It has no title bar of its own: the activity bar's
// button names and toggles it, and Escape closes it from inside. Its controls
// reach into the macOS top drag band, so it is a control group (desktop.css).
function ActivityPanel() {
    const m = useMessages();
    const { activeItemId, close } = useActivityBar();
    if (!activeItemId) return null;
    const def = ITEM_DEFS.find((d) => d.id === activeItemId);
    if (!def) return null;
    const Body = def.Panel;
    return (
        <aside
            aria-label={def.label(m)}
            data-app-controls=""
            className="h-full bg-sidebar"
            onKeyDown={(event) => {
                // A popup inside (a select, the date picker) closes itself first.
                if (event.key !== "Escape" || event.defaultPrevented) return;
                close();
            }}
        >
            <Body />
        </aside>
    );
}

export default ActivityPanel;
