import { describe, expect, test } from "bun:test";
import { noteGroup, withVersionHeading } from "../src/pages/settings/components/release-notes";

describe("release notes", () => {
    test("a single-version update gets the same version section as a stitched one", () => {
        expect(withVersionHeading("### New\n\n- A", "v3.1.7")).toBe("## v3.1.7\n\n### New\n\n- A");
        const stitched = "## v3.1.7\n\n- A\n\n## v3.1.6\n\n- B";
        expect(withVersionHeading(stitched, "v3.1.7")).toBe(stitched);
    });

    test("current and legacy group titles map onto the same groups", () => {
        expect(noteGroup("New")).toBe("new");
        expect(noteGroup("Features")).toBe("new");
        expect(noteGroup("Performance")).toBe("improved");
        expect(noteGroup(" bug fixes ")).toBe("fixed");
        expect(noteGroup("Highlights")).toBe("highlights");
        expect(noteGroup("Refactors")).toBeUndefined();
        expect(noteGroup("constructor")).toBeUndefined();
    });
});
