import { createContext } from "react";
import type { ActivityItemId } from "./items";

export interface ActivityBarContextValue {
    items: Partial<Record<ActivityItemId, unknown>>;
    activeItemId: ActivityItemId | null;
    isOpen: boolean;
    toggle: (id: ActivityItemId) => void;
    close: () => void;
    registerItem: (id: ActivityItemId, payload: unknown | null, prevPayload?: unknown) => void;
}

export const ActivityBarContext = createContext<ActivityBarContextValue | null>(null);

// registerItem alone, in a context whose value never changes. Page roots register
// their panel payloads through it; reading the full context instead would re-render
// every kept-alive page root whenever any page registers or the panel toggles.
export const ActivityBarRegisterContext = createContext<ActivityBarContextValue["registerItem"] | null>(null);
