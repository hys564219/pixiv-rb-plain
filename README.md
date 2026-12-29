# Pixiv RB Plain Text

Display pixiv novel markup as plain text so Obsidian doesn't misinterpret it as wikilinks.
**Your Markdown files are never modified** — only the way they are displayed changes.

## What's new in 1.1.0

Version 1.0.1 used a `MutationObserver` in Live Preview to strip the `.cm-underline` class that Obsidian adds. That class is part of a decoration that Obsidian's editor (CM6) rebuilds on every redraw: you remove it → the editor notices the DOM no longer matches its internal state → it rebuilds → the class is removed again → a loop starts, and the text flickers between plain text and a hyperlink.

Version 1.1.0 takes a different route: **instead of editing the DOM after the fact, it replaces the entire tag with a plain-text widget inside the editor's decoration pipeline** (CM6 `Decoration.replace` + `WidgetType`). The node is created by the editor itself, so nothing fights over it, and flicker is impossible by design.

Other improvements:

- When the cursor enters a tag, it automatically reverts to the raw Markdown so you can edit it directly; when the cursor leaves, it turns back into plain text. Both look identical, so there is no visible jump.
- Tags inside code blocks and inline code are left untouched, which makes them easy to copy for submission.
- Reading mode now reads the raw text from `data-href`, which is more accurate than reading `textContent`.

## Supported syntax

| Syntax | Plain text mode | Pretty rendering mode |
| --- | --- | --- |
| `[[rb:漢字 > ふりがな]]` | Shown as raw text | Ruby text above the base text |
| `[[rb 漢字 > ふりがな]]` | Shown as raw text | Same as above |
| `[[emphasismark:テキスト > ﹅]]` | Shown as raw text | Emphasis marks above the text |
| `[[jumpuri:タイトル > URL]]` | Shown as raw text | Clickable external link |
| `[chapter:章タイトル]` | Shown as raw text | Centered bold chapter heading |
| `[newpage]` | Shown as raw text | Dashed "改ページ" page break |
| `[b:テキスト]` / `[i:テキスト]` | Shown as raw text | Bold / italic |
| `[pixivimage:ID]` / `[uploadedimage:ID]` | Shown as raw text | Small gray-background chip |
| `[jump:ページ番号]` | Shown as raw text | Small `→ page` chip |

> Only the first four rows (double brackets) would be misinterpreted as wikilinks by Obsidian; the rest are ordinary text to begin with.
> The plugin recognizes all of them so that Pretty rendering mode can handle them consistently.

## Installation

From Obsidian (once the plugin is listed in the community directory):

1. Go to **Settings → Community plugins → Browse**.
2. Search for **Pixiv RB Plain Text**.
3. Select **Install**, then **Enable**.

Manual installation:

1. Download `manifest.json`, `main.js`, and `styles.css` from the latest GitHub release.
2. Create a folder named `pixiv-rb-plain` inside `.obsidian/plugins/` in your vault.
3. Make sure `manifest.json`, `main.js`, and `styles.css` sit directly inside that folder (no extra nested folder).
4. In Obsidian, go to **Settings → Community plugins**, reload the list, and enable **Pixiv RB Plain Text**.

## Upgrading from 1.0.1

1. **Disable** the plugin in settings first.
2. Overwrite the old files with `main.js`, `styles.css`, and `manifest.json` from the new release.
3. Re-enable the plugin (you must re-enable it, otherwise the old code is still in memory).
4. Optionally press `Ctrl+P` → **Reload app without saving** once, to make sure the old `MutationObserver` is completely gone.

## Settings

Go to **Settings → Community plugins → Pixiv RB Plain Text**:

- **Plain text** (default): every tag is shown exactly as written in Markdown. Useful for checking your text against what you will submit to pixiv.
- **Pretty rendering**: ruby, emphasis marks, bold/italic, page breaks, and other tags are shown as typeset output. Takes effect immediately, no reload needed.

## Known limitations

- Wikilink pollution cannot be fully eliminated: `[[rb:...]]` is still treated as a note name in Obsidian's **graph view** and **unresolved links** panel. The plugin only handles the display layer. If those bother you, adjust your vault's graph filter settings, or keep submission drafts in a separate folder.
- The plugin depends on the CodeMirror 6 modules (`@codemirror/view`) exposed by the Obsidian runtime. If a future version removes that interface, the plugin automatically falls back to the conservative "add a class + CSS" approach: styling remains, but the `[[ ]]` brackets will not be shown.
- Works only in **Live Preview** and **Reading mode**. Source mode is already plain text and needs no handling.

## Privacy

This plugin collects no telemetry and makes no network requests. In Pretty rendering mode, clicking a `[[jumpuri:...]]` link opens the URL in your default browser.

## Maintenance

`tests/test-note.md` is a self-test note covering every supported format. Copy it into your vault and open it to check each item one by one.

`tests/selftest.js` is a self-test script for the detection logic (39 assertions). It requires `jsdom`:

```bash
npm i jsdom
node tests/selftest.js
```

After changing the regular expressions, run it once to make sure normal wikilinks are not affected.

## License

[MIT](./LICENSE)
