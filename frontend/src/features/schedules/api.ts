import { mutationOptions, type QueryClient, queryOptions } from "@tanstack/react-query";
import { type ApiError, api, type components, unwrap } from "@/lib/api";

export type Schedule = components["schemas"]["Schedule"];
export type ScheduleSource = components["schemas"]["ScheduleSource"];
export type ScheduleSourceType = components["schemas"]["ScheduleSourceType"];
export type ScheduleTrigger = components["schemas"]["ScheduleTrigger"];
export type ScheduleRunError = components["schemas"]["ScheduleRunError"];
export type CreateScheduleRequest = components["schemas"]["CreateScheduleRequest"];
export type UpdateScheduleRequest = components["schemas"]["UpdateScheduleRequest"];

export const SCHEDULES_QUERY_KEY = ["schedules"] as const;

export function schedulesQueryOptions() {
    return queryOptions<Schedule[], ApiError>({
        queryKey: SCHEDULES_QUERY_KEY,
        queryFn: async () => {
            const { data, error } = await api.GET("/schedules");
            return unwrap({ data: data ?? null, error: error ?? null }).schedules;
        },
        // Events are missed while the page is hidden, so showing it refetches.
        refetchOnMount: "always",
    });
}

// An SSE refresh can already have seen the run finish by the time a write
// returns. Reconcile from the list instead of replaying an older snapshot.
export function createScheduleMutationOptions(client: QueryClient) {
    return mutationOptions<void, ApiError, CreateScheduleRequest>({
        mutationFn: async (body) => {
            const { error } = await api.POST("/schedules", { body });
            if (error) throw error;
        },
        onSettled: () => client.invalidateQueries({ queryKey: SCHEDULES_QUERY_KEY }),
    });
}

export function updateScheduleMutationOptions(client: QueryClient, id: string) {
    return mutationOptions<void, ApiError, UpdateScheduleRequest>({
        scope: { id: `schedule:${id}` },
        mutationFn: async (body) => {
            const { error } = await api.PATCH("/schedules/{id}", { params: { path: { id } }, body });
            if (error) throw error;
        },
        onSettled: () => client.invalidateQueries({ queryKey: SCHEDULES_QUERY_KEY }),
    });
}

export async function deleteSchedule(id: string): Promise<void> {
    const { error } = await api.DELETE("/schedules/{id}", { params: { path: { id } } });
    if (error) throw error;
}

export async function runSchedule(id: string): Promise<void> {
    const { error } = await api.POST("/schedules/{id}/run", { params: { path: { id } } });
    if (error) throw error;
}
