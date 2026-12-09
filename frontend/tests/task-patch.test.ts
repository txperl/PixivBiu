import { describe, expect, test } from "bun:test";
import type { DownloadTask } from "../src/features/downloads/api";
import { taskEventPatch } from "../src/features/downloads/task-patch";
import type { InboxEvent } from "../src/features/events";

const task = (patch: Partial<DownloadTask> = {}): DownloadTask =>
    ({ id: "t1", status: "running", downloaded_bytes: 10, size_bytes: 100, error: null, ...patch }) as DownloadTask;

const event = (type: string, data: Record<string, unknown> = {}): InboxEvent =>
    ({
        id: "1",
        topic: "download",
        type,
        ts: "2026-10-05T00:01:00Z",
        data: { job_id: "a", task_id: "t1", ...data },
    }) as InboxEvent;

describe("task event patch", () => {
    test("addresses the task the event names", () => {
        const p = taskEventPatch(event("task.started"));
        expect(p?.jobId).toBe("a");
        expect(p?.taskId).toBe("t1");
    });

    test("ignores job events", () => {
        expect(taskEventPatch(event("job.completed"))).toBeNull();
    });

    test("keeps the task's identity when an event changes nothing", () => {
        const t = task();
        expect(taskEventPatch(event("task.started"))?.patch(t)).toBe(t);
        expect(taskEventPatch(event("task.progress", { downloaded: 10, total: 100 }))?.patch(t)).toBe(t);
    });

    test("progress keeps the known size when the event has none", () => {
        const next = taskEventPatch(event("task.progress", { downloaded: 60, total: 0 }))?.patch(task());
        expect(next).toMatchObject({ downloaded_bytes: 60, size_bytes: 100 });
    });

    test("completion fills the byte count to the known size", () => {
        const next = taskEventPatch(event("task.completed"))?.patch(task());
        expect(next).toMatchObject({ status: "completed", downloaded_bytes: 100 });
    });

    test("failure records the reason", () => {
        const next = taskEventPatch(event("task.failed", { error: "timeout" }))?.patch(task());
        expect(next).toMatchObject({ status: "failed", error: "timeout", downloaded_bytes: 10 });
    });
});
