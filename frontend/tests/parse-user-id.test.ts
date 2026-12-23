import { expect, test } from "bun:test";
import { parseUserId } from "../src/features/schedules/parse-user-id";

test("reads an id or a profile link, and leaves names alone", () => {
    for (const text of [
        "12345",
        " 12345 ",
        "https://www.pixiv.net/users/12345",
        "https://www.pixiv.net/en/users/12345/artworks?p=2",
        "pixiv.net/u/12345",
        "https://www.pixiv.net/member.php?id=12345",
        "https://www.pixiv.net/member_illust.php?type=all&id=12345",
    ]) {
        expect(parseUserId(text)).toBe(12345);
    }
    for (const text of [
        "",
        "0",
        "miku39",
        "39 miku",
        "https://www.pixiv.net/artworks/12345",
        "https://example.com/users/1",
    ]) {
        expect(parseUserId(text)).toBeNull();
    }
});
