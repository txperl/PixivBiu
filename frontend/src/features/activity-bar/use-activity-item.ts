import { useContext, useEffect } from "react";
import { ActivityBarRegisterContext } from "./activity-bar-context";
import type { ActivityItemId } from "./items";
import { useActivityBar } from "./use-activity-bar";

export function useActivityItem<T>(id: ActivityItemId, payload: T | null): void {
    const registerItem = useContext(ActivityBarRegisterContext);
    if (!registerItem) throw new Error("useActivityItem must be used inside <ActivityBarProvider>");
    useEffect(() => {
        registerItem(id, payload);
        return () => registerItem(id, null, payload);
    }, [id, payload, registerItem]);
}

export function useActivityItemData<T>(id: ActivityItemId): T | null {
    const { items } = useActivityBar();
    return (items[id] as T | undefined) ?? null;
}
