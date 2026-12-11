import { describe, expect, test } from "bun:test";
import { createConfigWriter, type WriteOutcome } from "../src/features/settings/config-writer";

type View = { saved: string };

// A write whose response the test releases by hand, to control interleaving.
function harness(respond?: (key: string, value: string) => WriteOutcome<View, string> | "throw") {
    const calls: [string, string][] = [];
    const waiting: (() => void)[] = [];
    const events: string[] = [];
    const busy: string[][] = [];
    const writer = createConfigWriter<View, string>({
        write: (key, value) => {
            calls.push([key, value]);
            return new Promise((resolve, reject) => {
                waiting.push(() => {
                    const out = respond?.(key, value) ?? { data: { saved: `${key}=${value}` }, error: null };
                    if (out === "throw") reject(new Error("offline"));
                    else resolve(out);
                });
            });
        },
        onSaved: (key, value, view) => events.push(`saved ${key}=${value} (${view.saved})`),
        onFailed: (key, value, error) => events.push(`failed ${key}=${value} (${error})`),
        onBusy: (keys) => busy.push([...keys].sort()),
    });
    const release = async () => {
        waiting.shift()?.();
        // Let the awaited write and the loop's next step settle.
        for (let i = 0; i < 5; i++) await Promise.resolve();
    };
    return { writer, calls, events, busy, release };
}

describe("config writer", () => {
    test("writes one key per request, in order", async () => {
        const h = harness();
        h.writer.enqueue("a", "1");
        h.writer.enqueue("b", "2");
        expect(h.calls).toEqual([["a", "1"]]);
        await h.release();
        expect(h.calls).toEqual([
            ["a", "1"],
            ["b", "2"],
        ]);
        await h.release();
        expect(h.events).toEqual(["saved a=1 (a=1)", "saved b=2 (b=2)"]);
    });

    test("keeps only the latest waiting value per key", async () => {
        const h = harness();
        h.writer.enqueue("a", "on");
        h.writer.enqueue("a", "off");
        h.writer.enqueue("a", "on");
        h.writer.enqueue("a", "off");
        await h.release();
        await h.release();
        expect(h.calls).toEqual([
            ["a", "on"],
            ["a", "off"],
        ]);
    });

    test("skips a value that is already on its way", async () => {
        const h = harness();
        h.writer.enqueue("a", "x");
        h.writer.enqueue("a", "x");
        await h.release();
        expect(h.calls).toEqual([["a", "x"]]);
    });

    test("a failure is reported and later keys still write", async () => {
        const h = harness((key, value) =>
            key === "a"
                ? { data: null, error: "bad" }
                : key === "b"
                  ? "throw"
                  : { data: { saved: value }, error: null },
        );
        h.writer.enqueue("a", "1");
        h.writer.enqueue("b", "2");
        h.writer.enqueue("c", "3");
        await h.release();
        await h.release();
        await h.release();
        expect(h.events).toEqual(["failed a=1 (bad)", "failed b=2 (null)", "saved c=3 (3)"]);
    });

    test("reports busy keys until the queue drains", async () => {
        const h = harness();
        h.writer.enqueue("a", "1");
        h.writer.enqueue("b", "2");
        expect(h.writer.isBusy("a")).toBe(true);
        expect(h.writer.isBusy("b")).toBe(true);
        await h.release();
        expect(h.writer.isBusy("a")).toBe(false);
        await h.release();
        expect(h.busy.at(-1)).toEqual([]);
        expect(h.busy).toContainEqual(["a", "b"]);
    });
});
