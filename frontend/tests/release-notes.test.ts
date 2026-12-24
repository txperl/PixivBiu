import { describe, expect, test } from "bun:test";
import { localizedNotes, noteGroup } from "../src/pages/settings/components/release-notes";

describe("release notes", () => {
    test("notes follow the UI language and fall back to English per release", () => {
        const translated = { en: "- A", "zh-CN": "- 甲" };
        expect(localizedNotes(translated, "zh-CN")).toEqual({ locale: "zh-CN", text: "- 甲" });
        expect(localizedNotes(translated, "ja")).toEqual({ locale: "en", text: "- A" });
        expect(localizedNotes({ en: "- A" }, "zh-CN")).toEqual({ locale: "en", text: "- A" });
    });

    test("current and legacy group titles map onto the same groups", () => {
        expect(noteGroup("New")).toBe("new");
        expect(noteGroup("Features")).toBe("new");
        expect(noteGroup("Performance")).toBe("improved");
        expect(noteGroup(" bug fixes ")).toBe("fixed");
        expect(noteGroup("Highlights")).toBe("highlights");
        expect(noteGroup("新功能")).toBeUndefined();
        expect(noteGroup("Refactors")).toBeUndefined();
        expect(noteGroup("constructor")).toBeUndefined();
    });
});
