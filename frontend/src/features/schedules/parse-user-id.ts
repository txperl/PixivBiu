// The Pixiv user id in what someone typed or pasted: the bare id, or a link to
// the user's page. Null when it is a name to search for.
export function parseUserId(text: string): number | null {
    const input = text.trim();
    const match =
        /^(\d+)$/.exec(input) ??
        /pixiv\.net\/(?:[a-z]{2}\/)?(?:users|u)\/(\d+)/i.exec(input) ??
        /pixiv\.net\/member(?:_illust)?\.php\?(?:.*&)?id=(\d+)/i.exec(input);
    const id = match ? Number(match[1]) : 0;
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}
