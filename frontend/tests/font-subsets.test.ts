import { expect, test } from "bun:test";
import ranges from "@fontsource-variable/google-sans/unicode.json";

test("Google Sans subsets use the Unicode ranges of the installed fonts", async () => {
    const css = await Bun.file(new URL("../src/styles/google-sans.css", import.meta.url)).text();
    const faces = css.matchAll(/google-sans-([\w-]+)-wght-normal\.woff2[^}]*unicode-range:\s*([^;]+);/g);
    const subsets = Array.from(faces, ([, name, range]) => [name, range.replace(/\s/g, "")]);
    expect(subsets).toEqual([
        ["symbols", ranges.symbols],
        ["latin-ext", ranges["latin-ext"]],
        ["latin", ranges.latin],
    ]);
});
