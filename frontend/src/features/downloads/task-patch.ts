import type { InboxEvent } from "@/features/events";
import type { DownloadJob, DownloadStatus, DownloadTask } from "./api";
import type { TaskCancelledData, TaskCompletedData, TaskFailedData, TaskProgressData, TaskStartedData } from "./types";

// Returns the same job if no task matched or the patcher signalled a
// no-op by returning its argument; otherwise a clone with the patched
// task. Callers use === equality on the result to skip downstream work.
export function patchJobTask(
    job: DownloadJob,
    taskId: string,
    patcher: (task: DownloadTask) => DownloadTask,
): DownloadJob {
    let changed = false;
    const tasks = job.tasks.map((t) => {
        if (t.id !== taskId) return t;
        const next = patcher(t);
        if (next !== t) changed = true;
        return next;
    });
    return changed ? { ...job, tasks } : job;
}

export type TaskEventPatch = {
    jobId: string;
    taskId: string;
    patch: (task: DownloadTask) => DownloadTask;
};

const TASK_END_STATUS: Record<string, DownloadStatus> = {
    "task.completed": "completed",
    "task.failed": "failed",
    "task.cancelled": "cancelled",
};

// What one `download` task.* event does to its task, or null for any other
// event. The tracked-job store and the paginated list both hold copies of the
// same jobs, so they share this instead of each reading the wire payloads.
export function taskEventPatch(ev: InboxEvent): TaskEventPatch | null {
    if (ev.type === "task.started") {
        const d = ev.data as TaskStartedData;
        return {
            jobId: d.job_id,
            taskId: d.task_id,
            patch: (t) => (t.status === "running" ? t : { ...t, status: "running" }),
        };
    }
    if (ev.type === "task.progress") {
        const d = ev.data as TaskProgressData;
        return {
            jobId: d.job_id,
            taskId: d.task_id,
            patch: (t) => {
                const size = d.total > 0 ? d.total : t.size_bytes;
                if (t.downloaded_bytes === d.downloaded && t.size_bytes === size) return t;
                return { ...t, downloaded_bytes: d.downloaded, size_bytes: size };
            },
        };
    }
    const status = TASK_END_STATUS[ev.type];
    if (!status) return null;
    const d = ev.data as TaskCompletedData | TaskFailedData | TaskCancelledData;
    const failure = ev.type === "task.failed" ? (d as TaskFailedData).error : undefined;
    return {
        jobId: d.job_id,
        taskId: d.task_id,
        patch: (t) => ({
            ...t,
            status,
            error: failure ?? t.error ?? null,
            downloaded_bytes: status === "completed" && t.size_bytes > 0 ? t.size_bytes : t.downloaded_bytes,
        }),
    };
}
