import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { useEventStream, useRefreshOnReconnect } from "@/features/events";
import { SCHEDULES_QUERY_KEY, type Schedule, schedulesQueryOptions } from "./api";

// The scheduled tasks, refetched whenever the server says one changed.
export function useSchedules() {
    const client = useQueryClient();
    const { subscribe } = useEventStream();
    const refresh = useCallback(() => void client.invalidateQueries({ queryKey: SCHEDULES_QUERY_KEY }), [client]);

    useRefreshOnReconnect(refresh);
    useEffect(() => subscribe("schedule", refresh), [subscribe, refresh]);

    return useQuery(schedulesQueryOptions());
}

// Puts a mutation's result in the list without waiting for the event.
export function usePatchSchedules() {
    const client = useQueryClient();
    return (patch: (list: Schedule[]) => Schedule[]) =>
        client.setQueryData<Schedule[]>(SCHEDULES_QUERY_KEY, (list) => list && patch(list));
}
