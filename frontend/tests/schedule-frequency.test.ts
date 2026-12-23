import { describe, expect, test } from "bun:test";
import { draftOf, triggerOf } from "../src/features/schedules/frequency";

describe("schedule frequency", () => {
    test("round-trips what the server sends", () => {
        for (const trigger of [{ every: "day", at: "03:05" }, { every: "30m" }, { every: "1h" }, { every: "168h" }]) {
            expect(triggerOf(draftOf(trigger))).toEqual(trigger);
        }
    });

    test("keeps an interval within what the server takes", () => {
        const draft = draftOf({ every: "6h" });
        const every = (amount: number, unit: "m" | "h") => triggerOf({ ...draft, interval: { amount, unit } }).every;
        expect(every(5, "m")).toBe("15m");
        expect(every(0, "h")).toBe("1h");
        expect(every(999, "h")).toBe("168h");
        expect(every(120, "m")).toBe("2h");
        expect(every(90, "m")).toBe("90m");
    });

    test("keeps the other kind while switching", () => {
        const draft = draftOf({ every: "45m" }, draftOf({ every: "day", at: "21:30" }));
        expect(triggerOf({ ...draft, daily: true })).toEqual({ every: "day", at: "21:30" });
    });
});
