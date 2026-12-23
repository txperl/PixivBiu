import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { useEventStream, useRefreshOnReconnect } from "@/features/events";
import { SCHEDULES_QUERY_KEY, schedulesQueryOptions } from "./api";

// The scheduled tasks, refetched whenever the server says one changed.
export function useSchedules() {
    const client = useQueryClient();
    const { subscribe } = useEventStream();
    const refresh = useCallback(() => void client.invalidateQueries({ queryKey: SCHEDULES_QUERY_KEY }), [client]);

    useRefreshOnReconnect(refresh);
    useEffect(() => subscribe("schedule", refresh), [subscribe, refresh]);

    return useQuery(schedulesQueryOptions());
}
