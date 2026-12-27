// Exercise the built viewer over loopback and the sandboxed desktop protocol.
// This fixture never connects to a Pixiv account.
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');

const author = { id: 2, name: 'Aoi', account: 'aoi', profile_image_urls: { medium: '' } };
const me = { ...author, id: 1, name: 'Ren' };
const row = { id: 10, user: author, date: '2025-02-01T00:00:00Z', comment: 'A quiet afternoon(heaven) (unknown)', has_replies: true };
const stamp = { stamp_id: 304, stamp_url: 'https://s.pximg.net/common/images/stamp/generated-stamps/304_s.jpg' };

function commentFixture() {
    let writes;
    let comments;
    let replies;
    let closed;
    let readGate;
    let rejectDelete;
    let replyReads;
    let deleteRequests;
    function reset() {
        comments = [row, { ...row, id: 11, user: null, comment: '', stamp, has_replies: false }];
        replies = [{ ...row, id: 12, user: me, comment: 'Thank you', has_replies: false }];
        writes = [];
        closed = false;
        rejectDelete = false;
        replyReads = 0;
        deleteRequests = 0;
    }
    reset();
    function handle(req, res, path) {
        const json = (data, status = 200) => {
            res.writeHead(status, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(data));
        };
        if (path === '/api/v1/illusts/2/comments' && req.method === 'GET') {
            const respond = () => json(closed ? { closed: true, comments: [] } : { closed, comments, total_comments: comments.length + replies.length });
            if (readGate) readGate.then(respond);
            else respond();
        } else if (path === '/api/v1/illust-comments/10/replies') {
            replyReads++;
            json({ comments: replies, closed });
        } else if (path === '/api/v1/comment-stamps') {
            json([stamp]);
        } else if (path === '/api/v1/comment-stamps/304/image' || /^\/api\/v1\/comment-emojis\/\d+\/image$/.test(path)) {
            res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
            res.end('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><circle cx="40" cy="40" r="35" fill="#ffba60"/></svg>');
        } else if (path === '/api/v1/illusts/2/comments' && req.method === 'POST') {
            assert.equal(req.headers['x-pixivbiu-app'], '1');
            let body = '';
            req.on('data', chunk => { body += chunk; });
            req.on('end', () => {
                const data = JSON.parse(body);
                writes.push(data);
                if (data.comment === 'timeout') return json({ kind: 'upstream', code: 'upstream_error' }, 502);
                const id = 100 + writes.length;
                const list = data.parent_comment_id ? replies : comments;
                list.unshift({ ...row, id, user: me, comment: data.comment ?? '', stamp: data.stamp_id ? stamp : undefined, has_replies: false });
                setTimeout(() => json({ comment_id: id }, 201), 100);
            });
        } else if (path === '/api/v1/illust-comments/101' && req.method === 'DELETE') {
            deleteRequests++;
            assert.equal(req.headers['x-pixivbiu-app'], '1');
            assert.equal(new URL(req.url, 'http://fixture').searchParams.get('parent_comment_id'), '10');
            if (rejectDelete) {
                json({ kind: 'upstream', code: 'upstream_error' }, 502);
            } else {
                replies.shift();
                res.writeHead(204);
                res.end();
            }
        } else return false;
        return true;
    }
    async function check({ win, click, waitFor, mode, baseUrl }) {
        reset();
        const gate = Promise.withResolvers();
        readGate = gate.promise;
        const evaluate = code => win.webContents.executeJavaScript(code);
        const button = label => `button[aria-label="${label}"]`;
        const find = selector => `document.querySelector('${selector}')`;
        const press = async label => {
            const selector = button(label);
            await waitFor(`${find(selector)} && !${find(selector)}.disabled`);
            await evaluate(`${find(selector)}.scrollIntoView({block:'nearest'})`);
            await waitFor(`(() => {
                const b = ${find(selector)};
                const r = b.getBoundingClientRect();
                return b.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2));
            })()`);
            await click(selector);
        };
        const action = async text => {
            const target = `Array.from(document.querySelectorAll('[data-comments] button, [data-slot="popover-content"] button')).find(b=>b.textContent.trim()==='${text}')`;
            await waitFor(`!!${target}`);
            await evaluate(`${target}.click()`);
        };
        const deletes = `Array.from(document.querySelectorAll('[data-comments] article button')).filter(b => b.textContent === 'Delete')`;
        const checkArrival = async (fresh = true) => {
            assert.ok(await evaluate(`(() => {
                const moving = Array.from(document.querySelectorAll('[data-comments] article')).filter(row => row.getAnimations().length);
                if (!${fresh} || matchMedia('(prefers-reduced-motion: reduce)').matches) return moving.length === 0;
                return moving.length === 1 && moving[0] === ${deletes}[0]?.closest('article');
            })()`), 'only a newly confirmed row animates, once and subject to reduced motion');
        };
        const checkOwn = async count => {
            await waitFor(`${deletes}.length === ${count}`);
            assert.ok(await evaluate(`(() => {
                const badges = Array.from(document.querySelectorAll('[data-comments] article a span')).filter(s => s.textContent === 'You');
                return badges.length === ${count} && ${deletes}.every((b, i) =>
                    badges[i].closest('a').getAttribute('href') === '/user/1' &&
                    badges[i].closest('article') === b.closest('article') &&
                    badges[i].closest('a').querySelector('[aria-label="Artist"]') &&
                    b.previousElementSibling?.textContent === 'Reply');
            })()`), 'only the current account has the You badge and Delete, independently of the artist marker');
        };
        const editor = find('[data-comments] textarea');
        const sendShortcut = (times = 1) => evaluate(`for (let i=0;i<${times};i++) ${editor}.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true,cancelable:true}))`);
        const sent = find(`[data-comment-editor] ${button('Sent')}`);
        const checkSent = async () => {
            await waitFor(`${sent}?.disabled && ${find('[data-comments] [role="status"].sr-only')}?.textContent === 'Sent'`);
            assert.ok(await evaluate(`!${find('[data-comments] header')}.innerText.includes('Sent')`),
                'success is shown on Send and announced without adding header text');
        };
        const type = async text => {
            await evaluate(`${editor}.focus()`);
            await win.webContents.insertText(text);
            await waitFor(`${editor}.value===${JSON.stringify(text)}`);
        };
        const esc = async () => {
            win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
            win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
            await delay(150);
        };
        if (mode === 'native') await evaluate("localStorage.setItem('pixivbiu.theme','dark')");
        await win.loadURL(`${baseUrl}/ranking?illust=2`);
        win.show();
        win.focus();
        const checkActions = async (count) => {
            await waitFor(`(() => {
                const entry = ${find(button('Comments'))};
                if (!entry || !entry.parentElement.querySelector('button[aria-label="Bookmark"]')) return false;
                const bar = entry.parentElement;
                const source = document.querySelector('a[aria-label="Open on Pixiv"]');
                const stats = source?.closest('dl')?.parentElement.firstElementChild;
                if (!stats || stats.children.length !== 3 || stats.scrollWidth > stats.clientWidth) return false;
                const values = Array.from(stats.children, cell => cell.textContent);
                return values.join('|') === '1kViews|100Bookmarks|${count}Comments' &&
                    entry.innerText.replace(/\\s/g, '') === 'Comments${count === '—' || !count ? '' : count}' && !!source.closest('dd') &&
                    bar.scrollWidth <= bar.clientWidth && !bar.closest('[data-slot="scroll-area-viewport"]');
            })()`);
        };
        const entry = find(button('Comments'));
        const back = find(`[data-comments] footer ${button('Back')}`);
        const openComments = async () => {
            await waitFor(`${entry}.getAnimations({subtree:true}).length === 0`);
            const rect = await evaluate(`(() => {
                window.commentToggle = ${entry};
                return window.commentToggle.getBoundingClientRect().toJSON();
            })()`);
            await press('Comments');
            await waitFor(`document.activeElement === ${back} && ${back}.getAnimations({subtree:true}).length === 0`);
            assert.ok(await evaluate(`window.commentToggle === ${back}`), 'the same button morphs into Back');
            const target = await evaluate(`${back}.getBoundingClientRect().toJSON()`);
            assert.ok(target.width === target.height && target.width < rect.height, 'Back is a compact circle');
            assert.ok(Math.abs(target.x - rect.x) <= 1, 'the left edge stays anchored');
            assert.ok(Math.abs(target.y + target.height / 2 - rect.y - rect.height / 2) <= 1);
        };
        const goBack = async () => {
            await press('Back');
            await waitFor(`document.activeElement === ${entry} && window.commentToggle === ${entry}`);
        };
        const collapse = async draft => {
            const close = find(button('Collapse editor'));
            await waitFor(`getComputedStyle(${back}).visibility === 'hidden' && getComputedStyle(${close}).opacity === '1'`);
            await press('Collapse editor');
            await waitFor(`${editor}?.clientHeight <= 40 && getComputedStyle(${close}).visibility === 'hidden' &&
                getComputedStyle(${back}).opacity === '1'`);
            assert.equal(await evaluate(`${editor}.value`), draft);
        };
        await checkActions('—');
        await waitFor(`document.querySelector('[data-slot="dialog-content"]')?.contains(document.activeElement)`);
        await waitFor(`document.querySelector('[data-slot="dialog-content"]').getAnimations().length === 0`);
        await openComments();
        await waitFor(`!!${editor} && !!document.querySelector('[data-comments] [role="status"] [data-slot="skeleton"]')`);
        assert.equal(await evaluate(`${find('[data-comments]')}.innerText.includes('Loading')`), false);
        assert.ok(await evaluate(`${editor}.clientHeight <= 40`), 'empty composer fits on one line');
        const sendRect = () => evaluate(`${find(button('Send'))}.getBoundingClientRect().toJSON()`);
        const collapsed = await sendRect();
        await click('[data-comments] textarea');
        await waitFor(`${editor}.clientHeight >= 52 &&
            ${editor}.getBoundingClientRect().bottom <= ${find(button('Send'))}.getBoundingClientRect().top + 1`);
        const expanded = await sendRect();
        for (const key of ['x', 'y', 'width', 'height']) {
            assert.ok(Math.abs(expanded[key] - collapsed[key]) <= 1, `expanding the editor keeps Send's ${key}`);
        }
        await waitFor(`getComputedStyle(${back}).visibility === 'hidden' &&
            Math.abs(${back}.getBoundingClientRect().left - ${editor}.parentElement.getBoundingClientRect().left - 5) <= 1`);
        assert.ok(await evaluate(`(() => {
            const input = ${editor};
            const close = ${find(button('Collapse editor'))};
            const picker = ${find(button('Emoji and stamps'))};
            const send = ${find(button('Send'))};
            const tools = [close, picker, send];
            const [a, b, c] = tools.map(tool => tool.getBoundingClientRect());
            return getComputedStyle(input.parentElement).boxShadow === 'none' &&
                getComputedStyle(input).outlineStyle === 'none' &&
                tools.every(tool => tool.offsetWidth >= 32 && tool.offsetHeight >= 32 && tool.querySelector('svg').clientWidth === 16) &&
                c.left - b.right >= 8 &&
                a.width === b.width && a.height === b.height && Math.abs(a.y - b.y) <= 1 &&
                getComputedStyle(close).color === getComputedStyle(picker).color;
        })()`), 'compact icons with ample spacing and full-size hit targets');
        await collapse('');
        await waitFor(`${editor}.clientHeight <= 40 && ${editor}.getBoundingClientRect().bottom >= ${collapsed.bottom - 1}`);
        await type('draft');
        assert.ok(await evaluate(`${find(button('Send'))}.disabled`), 'cannot send before permission is known');
        await sendShortcut();
        gate.resolve();
        readGate = undefined;
        await waitFor(`document.querySelector('[data-comments] img[alt="(heaven)"]')?.naturalWidth > 0`);
        assert.equal(writes.length, 0);
        assert.ok(await evaluate(`${editor}.value === 'draft' && !${find(button('Send'))}.disabled`));
        assert.ok(await evaluate("document.querySelector('[data-comments]').textContent.includes('(unknown)')"));
        assert.equal(await evaluate(`document.querySelectorAll('[data-comments] article').length`), 2);
        await checkOwn(0);
        await evaluate(`${editor}.dispatchEvent(new KeyboardEvent('keydown',{key:'f',bubbles:true,cancelable:true}))`);
        assert.equal(await evaluate("!!document.querySelector('[data-viewer-fullscreen]')"), false);
        await evaluate(`${editor}.setSelectionRange(2, 4)`);
        await press('Emoji and stamps');
        await press('(heaven)');
        await waitFor(`document.activeElement===${editor} && ${editor}.value==='dr(heaven)t' && ${editor}.selectionStart===10`);
        await press('Emoji and stamps');
        await waitFor(`!!${find('[data-slot="popover-content"]')}`);
        await collapse('dr(heaven)t');
        await waitFor(`!${find('[data-slot="popover-content"]')}`);
        assert.ok(await evaluate(`${editor}.clientHeight <= 40`), 'closing the picker does not reopen the editor');
        await press('Emoji and stamps');
        await action('Stamps');
        await waitFor(`!!${find(button('Stamp 304'))}`);
        await esc();
        await waitFor(`!${find(button('Stamp 304'))} && ${editor}?.value==='dr(heaven)t'`);
        await action('Show replies');
        await checkOwn(1);
        await action('Reply');
        await waitFor(`document.activeElement===${editor} && ${editor}.value===''`);
        await type('reply');
        await collapse('reply');
        assert.ok(await evaluate(`!!${find(button('Cancel reply'))}`), 'collapse keeps the reply target');
        await click('[data-comments] textarea');
        await press('Emoji and stamps');
        await action('Stamps');
        await press('Stamp 304');
        await waitFor(`!!${find(button('Remove stamp'))}`);
        await waitFor(`document.querySelector('[data-slot="popover-content"]').getBoundingClientRect().bottom <=
            document.querySelector('button[aria-label="Cancel reply"]').getBoundingClientRect().top`);
        assert.equal(await evaluate(`${editor}.value`), 'reply');
        assert.equal(writes.length, 0);
        await esc();
        await waitFor(`!${find(button('Remove stamp'))} && ${editor}?.value==='reply'`);
        await press('Emoji and stamps');
        await press('Stamp 304');
        await action('Send stamp');
        await waitFor(`${editor}?.value==='reply' && document.querySelectorAll('[data-comments] article').length===4`);
        await checkArrival();
        await checkSent();
        // The Sent button is disabled even though a stamp preserves the reply draft.
        await sendShortcut();
        await waitFor(`${find(button('Send'))}?.disabled === false && ${editor}.value === 'reply'`);
        assert.deepEqual(writes, [{ account_id: 1, parent_comment_id: 10, stamp_id: 304 }]);
        await esc();
        await waitFor(`${editor}?.value==='dr(heaven)t'`);
        await action('Hide replies');
        await checkOwn(0);
        await action('Show replies');
        await checkOwn(2);
        await checkArrival(false);
        const point = await evaluate(`(() => {
            const button = ${deletes}[0];
            button.scrollIntoView({block:'nearest'});
            const r = button.getBoundingClientRect();
            return {x:Math.round(r.x + r.width / 2), y:Math.round(r.y + r.height / 2)};
        })()`);
        const clickDelete = () => {
            for (const type of ['mouseDown', 'mouseUp']) {
                win.webContents.sendInputEvent({ type, button: 'left', clickCount: 1, ...point });
            }
        };
        clickDelete();
        await waitFor("document.activeElement?.textContent==='Cancel'");
        clickDelete();
        await checkOwn(2);
        assert.equal(replies.length, 2, 'second click at the same position cancels deletion');
        clickDelete();
        await waitFor("document.activeElement?.textContent==='Cancel'");
        await esc();
        await checkOwn(2);
        await action('Delete');
        rejectDelete = true;
        await action('Delete now');
        await waitFor(`!!${find('[data-comments] article [role="alert"]')}`);
        await checkArrival(false);
        assert.equal(replies.length, 2, 'a rejected deletion keeps the original reply');
        rejectDelete = false;
        const before = await evaluate(`(() => {
            const [stamp, next] = document.querySelectorAll('[data-comments] article article');
            return [stamp.offsetTop, next.offsetTop];
        })()`);
        const readsBeforeDelete = replyReads;
        await evaluate(`(() => {
            const button = Array.from(document.querySelectorAll('[data-comments] article button')).find(b => b.textContent === 'Delete now');
            button.click();
            button.click();
        })()`);
        if (!(await evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches"))) {
            await waitFor(`!!document.querySelector('[data-comments] article article[inert]')?.getAnimations().length`);
            await evaluate(`document.querySelector('[data-comments] article article[inert]').getAnimations()[0].pause()`);
            const deadline = Date.now() + 2000;
            while (replyReads === readsBeforeDelete && Date.now() < deadline) await delay(20);
            assert.equal(replyReads, readsBeforeDelete + 1, 'the thread refresh does not wait for the exit animation');
            await evaluate(`document.querySelector('[data-comments] article article[inert]').getAnimations()[0].play()`);
            await waitFor(`(() => {
                const [stamp, next] = document.querySelectorAll('[data-comments] article article');
                return stamp?.inert && next && next.offsetTop < ${before[1]} && next.offsetTop > ${before[0]};
            })()`);
        }
        await waitFor("document.querySelectorAll('[data-comments] article').length===3");
        assert.equal(deleteRequests, 2, 'one failure and one retry, including a repeated click');
        assert.equal(await evaluate(`${find('[data-comments] article article')}.offsetTop`), before[0],
            'the following reply settles in the deleted stamp’s place');
        await checkOwn(1);
        // The next draft can clear the checkmark before the new comment reaches the list.
        const refresh = Promise.withResolvers();
        readGate = refresh.promise;
        await sendShortcut(2);
        await waitFor(`${editor}?.value===''`);
        await checkSent();
        assert.deepEqual(writes[1], { account_id: 1, comment: 'dr(heaven)t' });
        await type('timeout');
        await waitFor(`!${sent} && !${find(button('Send'))}.disabled`);
        refresh.resolve();
        readGate = undefined;
        await waitFor(`document.querySelectorAll('[data-comments] img[alt="(heaven)"]').length===2`);
        await checkArrival();
        await checkOwn(2);
        await press('Send');
        await waitFor(`!!${find('[data-comments] [role="alert"]')}`);
        assert.ok(await evaluate(`!${sent} && document.activeElement === ${editor}`), 'an unconfirmed write keeps the draft open');
        assert.equal(await evaluate(`${editor}.value`), 'timeout');
        assert.ok(await evaluate(`${find(button('Send'))}.disabled`));
        const verify = Promise.withResolvers();
        readGate = verify.promise;
        await action('Refresh comments');
        await waitFor(`${editor}.readOnly && ${find(button('Send'))}.disabled`);
        await sendShortcut();
        verify.resolve();
        readGate = undefined;
        await waitFor(`!${editor}.readOnly && !${find(button('Send'))}.disabled`);
        assert.equal(await evaluate(`${editor}.value`), 'timeout', 'verification keeps the original draft');
        await waitFor(`getComputedStyle(${back}).visibility === 'hidden' && ${deletes}[0].closest('article').getAnimations().length === 0`);
        await checkArrival(false);
        assert.equal(writes.length, 3);
        await esc();
        await waitFor(`document.activeElement===${find(button('Comments'))}`);
        await checkActions(4);
        if (mode === 'browser') {
            win.setSize(384, 750);
            await delay(350);
            await checkActions(4);
            await press('Comments');
            await waitFor(`${editor}?.value==='timeout'`);
            await action('Show replies');
            await checkOwn(2);
            await waitFor(`(() => {
                const rect = document.querySelector('[data-comments]').getBoundingClientRect();
                const input = ${editor}.getBoundingClientRect();
                return rect.height > innerHeight * 0.5 && input.bottom <= rect.bottom && input.right <= rect.right;
            })()`);
            await esc();
            await waitFor(`document.activeElement===${find(button('Comments'))}`);
        }
        await openComments();
        await waitFor(`${editor}?.value==='timeout'`);
        await evaluate(`${editor}.select()`);
        await type('long draft\n'.repeat(12));
        await waitFor(`${editor}.clientHeight > 50`);
        await collapse('long draft\n'.repeat(12));
        await goBack();
        closed = true;
        await openComments();
        await waitFor(`${find('[data-comments]')}?.textContent.includes('turned off comments')`);
        assert.equal(await evaluate(`!!${editor} || !!document.querySelector('[data-comments] article')`), false);
        await goBack();
        await checkActions('—');
        console.log(`Viewer comments smoke passed: ${mode}`);
    }
    return { handle, check };
}

module.exports = commentFixture;
