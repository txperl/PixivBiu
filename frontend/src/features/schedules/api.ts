import { type Mutation, mutationOptions, type QueryClient, queryOptions } from "@tanstack/react-query";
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

const updateKey = (id: string) => [...SCHEDULES_QUERY_KEY, "update", id] as const;

export function updateScheduleMutationOptions(client: QueryClient, id: string) {
    return mutationOptions<void, ApiError, UpdateScheduleRequest>({
        mutationKey: updateKey(id),
        scope: { id: `schedule:${id}` },
        mutationFn: async (body) => {
            const { error } = await api.PATCH("/schedules/{id}", { params: { path: { id } }, body });
            if (error) throw error;
        },
        onSettled: () => client.invalidateQueries({ queryKey: SCHEDULES_QUERY_KEY }),
    });
}

/** The edits of a task that are not in the list yet, oldest first. */
export function pendingEditsOptions(id: string) {
    return {
        filters: { mutationKey: updateKey(id), status: "pending" as const },
        select: (mutation: Mutation) => mutation.state.variables as UpdateScheduleRequest,
    };
}

/** The task as it will be once the edits are saved. Pausing also ends its run. */
export function withEdits(schedule: Schedule, edits: readonly UpdateScheduleRequest[]): Schedule {
    const edited: Schedule = Object.assign({}, schedule, ...edits);
    if (edits.some((edit) => edit.enabled === false)) edited.state = "idle";
    return edited;
}

export async function deleteSchedule(id: string): Promise<void> {
    const { error } = await api.DELETE("/schedules/{id}", { params: { path: { id } } });
    if (error) throw error;
}

export async function runSchedule(id: string): Promise<void> {
    const { error } = await api.POST("/schedules/{id}/run", { params: { path: { id } } });
    if (error) throw error;
}
