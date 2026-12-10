# Session Folders — specification

Version 0.2.0 · OpenCode (Rune) Psychoscript plugin (contract 1.0) · companion repo: dankuomu/rune-plugins

## Purpose

Organize sessions into user folders and tags, across projects, inside the
left navigation sidebar of a session window — without touching native lists.

## Surfaces

| Surface | Registration | Notes |
|---|---|---|
| Sidebar section | `ctx.AddSlot({ at: "sidebar.section", order: 90 })` | Below native actions, above native session list |
| Side panel tab | `ctx.AddPanel({ id: "main", title: "Session Folders", icon: "folder", order: 10 })` | Search field + same tree, rows have a menu button |
| Command | `ctx.AddCommand({ id: "open", title: "Session Folders: show", slash: "folders" })` | Opens the panel |

## Data model (Store, per plugin)

| Key | Shape | Meaning |
|---|---|---|
| `state` | `{ [sessionId]: { folder: string, tags: string[] } }` | Per-session folder path ("" = ungrouped) and tags |
| `groups` | `string[]` | All folder paths ever created, e.g. ["Work", "Work/Client"] |
| `collapsed` | `{ [path]: boolean }` | Collapsed folders; key `__ungrouped` controls the Ungrouped section (absent = collapsed) |
| `query` (Memory) | `string` | Panel search text; ephemeral by design, resets on restart |

Folder paths are slash-separated hierarchies. Normalization: split on `/`,
trim each segment, drop empties. A folder includes sessions filed under itself
and any descendant folder.

## Features

1. **Folders**: create (prompt, `Work/Client` creates nested), rename (rewrites
   the whole subtree in `groups` and in every filed session), delete (removes
   the folder and its subtree; sessions become ungrouped, never deleted).
2. **Sidebar section**: "Folders" header with a `+` button (creates a folder
   and files the routed session into it), collapsible folder headers with
   session counts, "Ungrouped · N" section collapsed by default.
3. **Panel**: search across title, directory, folder path and tags; same tree.
4. **Session rows** (both surfaces, native-style): 16px tile with the project
   directory's first letter, single-line fading title, muted tags, trailing
   status (loader when busy, accent dot when waiting for permission/question,
   danger dot on error), routed session highlighted via selected fill.
   Click opens/focuses the session tab.
5. **Drag & drop**: rows are `dragItem`s (group `session-folders-session`);
   folder headers and the Ungrouped header are `dropZone`s (drop on Ungrouped
   unfiles the session).
6. **Session context menu** (right-click, at cursor): Open; move to any
   existing folder (current marked `✓`); New folder…; Tags…; Rename…
   (`PATCH /api/session/{id} {title}`); Copy session ID; Archive
   (`PATCH {archived: true}`); Delete… (confirm, then `DELETE`).
7. **Folder context menu**: Rename…, Delete folder (confirm).
8. **Tags**: comma-separated edit via prompt; trimmed, empties dropped;
   searchable; rendered muted after the title.
9. **Persistence**: `state`, `groups`, `collapsed` survive restarts (host
   Store → SQLite). Subagent sessions (`parentId`) are excluded from lists.

## Edge cases and acceptance criteria

- [ ] Fresh install: Folders header + collapsed Ungrouped with correct count; no plugin errors in log.
- [ ] Create "Work" via `+`: routed session appears inside it; Ungrouped count drops by 1.
- [ ] Create "Work/Client": nested under Work; Work count includes Client sessions.
- [ ] Duplicate folder name: no duplicate entry in `groups`.
- [ ] Rename "Work" → "Job": child paths and filed sessions rewritten; no orphan rows.
- [ ] Delete "Work": folder and children gone; sessions ungrouped, not deleted.
- [ ] Collapse a folder, restart app: still collapsed. Ungrouped toggle persists.
- [ ] Panel search matches by title, folder name, directory and tag; non-matching sessions hidden.
- [ ] Tags: set "casmi, important" → rendered muted; cleared with empty input; searchable.
- [ ] Right-click a row: menu opens at cursor; Rename updates the native list too.
- [ ] Copy session ID puts the raw id on the clipboard.
- [ ] Delete session: confirm dialog first; cancelled delete changes nothing.
- [ ] Session with empty title shows "Session"; tile letter falls back to "S".
- [ ] Times: today "HH:MM", yesterday "yesterday HH:MM", older "DD.MM" (manual format; host JS lacks `toLocale*` options).
- [ ] No `session-folders` errors in the app log on load, render, or menu actions.

## Known limitations / unverified

- **Drag & drop is implemented per API but not yet verified with a real pointer.**
  Scripted drag events on the headless stand did not trigger it (4 variants);
  needs manual verification on desktop.
- **Archive field unverified** on this build: `PATCH {archived: true}` assumed;
  if the field differs, the menu item silently does nothing.
- Dialog prompt/confirm option shapes follow the API docs examples; treated as
  best-effort (errors are swallowed, UI just doesn't act).
- Session ids are used as store keys without a server qualifier: two servers
  sharing an id would collide (accepted for the single-server case).
- No unread dot: the plugin Session API exposes no "viewed" state.
- Whitespace-only folder names pass the prompt check and create an invisible
  junk entry in `groups` (tree skips empty paths). Fix pending.
- Panel search text lives in Memory and resets on restart (by design).

## Verification (stand)

Headless stand on pve2 (dev build, isolated `RUNE_DIRS_ROOT` profile):

```sh
./target/dev-fast/opencode-desktop --snap shot.png --script flow.json \
  --at 6 --size 1400x900 --theme dark --tab-layout vertical
Grep the run log for "session-folders" — must be empty.
```

Verified flows: folder creation via `+` (prompt + routed session filed),
sidebar section render in the vertical layout, English labels.
