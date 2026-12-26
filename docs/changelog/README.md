# Changelogs

A release's changelog lives in `docs/changelog/<tag>/`, one file per UI language: `en.md`, `zh-CN.md`, `zh-TW.md`, `ja.md`. The app shows the one matching its language, and the GitHub release page shows the English one with links to `zh-CN.md` and `ja.md`. A release without a directory gets an English changelog generated from its commits.

## Format

```markdown
One or two sentences on what matters most. Optional.

### New

- One change per item

### Improved

- …

### Fixed

- …
```

- Leave out empty groups. Use no other headings and no HTML comments.
- Every language has the same groups in the same order with the same number of items.
- Headings use the app's own labels for each language, `settings_about_notes_*` in the [messages](../../frontend/src/i18n/messages/README.md): 新功能 / 改进 / 修复, 新功能 / 改進 / 修正, 新機能 / 改善 / 修正.

## Writing

1. List the commits since the previous release: `git log --no-merges --format=%s v3.2.3..HEAD`.
2. Write `en.md` for people who use the app. Say what they can now do or what no longer goes wrong, merge commits that make up one change, and leave out what they cannot notice. Dependency bumps share one item, "Security and dependency updates".
3. Translate the meaning, not the words. Take names of pages, buttons and settings from the messages, and follow their [typography](../../frontend/src/i18n/messages/README.md#typography).
4. Check with `node --test scripts/release-notes.test.mjs`, and preview the release page with `node scripts/release.mjs body v3.3.0 txperl/PixivBiu docs/changelog/v3.3.0/en.md /dev/stdout`.

## Before tagging

The checks compare the languages with each other, not with the code, so a missing change goes unnoticed. An agent preparing a release does this before creating the tag:

1. Go through every commit since the previous release, from the commit to be tagged. Match each one to an item, or have a reason to leave it out.
2. Show the maintainer the final copy in every language, with the changes left out and why.
3. Tag only after the maintainer approves the copy. If anything is merged after that, start again.
