# Session Folders — preliminary design

Port of **opencode-desktop-session-groups** (Electron GUI plugin) to a native
**OpenCode (Rune) Psychoscript** plugin. This document is the design baseline:
the source implementation is the reference for behavior; where Rune cannot
express a source feature, the gap is stated explicitly.

Source (read for this design): github.com/achekulaev/opencode-desktop-session-groups
v0.4.1 — `src/groups.ts`, `src/index.ts`, `src/gui.tsx`, `src/panel.tsx`,
`src/prefs.ts`, `src/settings.ts`, `src/data.ts`, `src/actions.ts`, README.

## 1. Source feature inventory

### Panel (Electron `Panel`, pinned side tab "Sessions")
- Tab title/label reflect state before opening: "N unread" text and a dot;
  a spinner while any session is working (also visible from other tabs).
- Groups and subgroups, nested by `/` paths. Collapsible; collapsed group
  shows a summary: count turns the unread color, or a spinner replaces the
  count while something inside is running.
- Ordering inside a group: unread first, then running, then the rest, each
  newest activity first. Activity time = `max(busy, idle) || created`
  (server `updated` moves on background changes and is not used).
- Status at a glance: spinner = running; dot = finished since last seen.
  Unread = `idle !== undefined && (viewed === undefined || idle > viewed)`.
- Subagents: chevron on hover/focus replaces the status dot; expands to list
  subagent sessions (running/idle). Expansion state is memory-only.
- Search: every session including archived, by title, project folder, group
  name; matching subagents appear under their parent.
- Archive: `showArchived` toggle (persisted); archived sessions stay in
  their group here while leaving the native sidebar. "File away in group…"
  = move + archive in one step. Archiving uses OpenCode's own archive.
- Manual unread marks are panel-owned (not shared with native sidebar/tabs):
  "Mark as unread" adds the dot, opening clears it, "Mark as read" clears
  both kinds. Persisted.
- Session menu: Open, Move to group…, File away in group…, Archive/Restore,
  Delete… (confirm; deletes session with messages and subagent sessions),
  Rename…, Mark as unread/read. Right-click opens the same menu.
- Group menu: rename, set default folder, set context, add subgroup, delete.
  Deleting a group moves its sessions to the **parent** group (or Ungrouped);
  it never deletes sessions.
- New session in a group: starts in the group's default folder (via
  `resolveFolder`: group → parents → home), with the model of the current
  session, else the last used one. Ungrouped new sessions start in home.

### Group context injection (server part)
- `ctx.session.hook("context", …)`: for the root session (subagent sessions
  resolve up the parent chain, depth-capped, cached), pushes the group's
  context chain (outermost group first) onto `request.system`.
- Applies from the next message, also in existing sessions; moving a session
  in/out of a group gains/loses the context immediately.
- Context cap: 100_000 characters, validated on save with an error.
- Default folder validation on save: expanded `~`, must exist and be a directory.

### Agent tools (server part, namespace `session_groups`)
`list` (with group scope, includeArchived, includeUngrouped), `current`,
`create` (permission `session_groups_create` checked against the new
session's folder before sending a first message), `move`, `remove`,
`archive`. A subagent's session belongs to its parent session's group.
Tools and panel share the same data; panel updates when the agent acts.

### Commands and header affordance
- `Show Sessions panel`; group-session command with `/group Work/Client`
  prompt syntax; "Remove session from group"; "New session group…".
- A group button in the session header (slot `session.header`).

### Storage (source)
- Session's group: **on the session**, metadata key `session-groups`
  = `{ group: "Work/Client" }`; legacy key `session-folders`
  = `{ folder: "…" }` still read and migrated on load. Shared by every
  client of the same server; survives plugin reinstall.
- Group definitions (default folder + context per path): server-side store
  (`groups`), so panel, tools and the context hook share them.
- Desktop prefs: `collapsed[]` (incl. `\u0000ungrouped` key),
  `showArchived`, `unread[]`; legacy `folders[]` migrated to `groups[]` once.
- Path normalization: split on `/`, trim segments, drop empties; empty → invalid.

## 2. Rune mapping (Electron → Psychoscript)

| Source concept | Rune equivalent | Status |
|---|---|---|
| GUI `Panel` (pinned tab) | `AddPanel` in window half | Available |
| Sidebar presence | `AddSlot "sidebar.section"` (our addition, source has only panel) | Done |
| `Store.global` prefs | `ctx.GetService("Store")` Value/Memory | Done (local map) |
| Group definitions (server KV) | Store `definitions` map (local) | P2; single-machine only |
| Session group in metadata | `Server.RequestAsync("PATCH", "/api/session/{id}", { metadata })` | P1; verify payload shape on stand |
| Context injection `session.hook("context")` | **No equivalent hook in either Rune half** | **Gap** — see §4 |
| Agent tools `ctx.tool.transform` | `AddMcpTool` (window/app half) | P3; namespace differs |
| Header group button | `AddTitlebarItem` or slot `session.header` | P1 |
| `/group` prompt command | `AddCommand` with slash | P1 |
| OpenCode archive | Server API archive (field unverified) | P1; verify |
| Drag onto group / Ungrouped | `ui.dragItem` + `ui.dropZone` (contract 1.15) | Implemented; pointer verification pending |

## 3. Current port status (0.2.0)

Done: folders tree + nesting + counts, sidebar section + panel, search
(panel, non-archived), collapse persistence, dragItem/dropZone on folders and
Ungrouped, session context menu (open/move/new folder/tags/rename/copy ID/
archive/delete), folder rename/delete, native-style rows (tile, status,
routed highlight), English UI. Verified on the pve2 stand via headless
`--snap`/`--script` (folder creation flow, renders, clean logs).

Gaps vs source: unread marks and ordering rank, activity-time sorting,
archived toggle + File away, subagents expansion, group default folders +
new-session-in-group, group context injection (blocked, §4), agent tools,
header button, `/group` command, metadata-based storage, delete-group →
parent (ours unfiles to root), folder validation on save, context length cap.
Our extension beyond source: per-session **tags**.

## 4. Open design questions

1. **Context injection**: Rune has no per-request system hook in either half.
   Options: (a) drop the feature; (b) surface group context as a composer pill
   / panel text (informational only, model doesn't receive it); (c) fork Rune
   to add a hook (heavy). Recommendation: (b) for visibility, revisit if the
   API grows a hook.
2. **Storage**: move group assignment from local Store to session metadata for
   cross-client parity (source behavior), keeping prefs/definitions local.
   Needs stand verification of the PATCH payload; legacy key migration
   (`session-folders` → `session-groups`) should be ported.
3. **Agent tools**: `AddMcpTool` namespace/shape differs from source;
   decide tool names and whether create-permission needs a Rune-side analogue.
4. **Drag verification**: scripted drags on the stand did not trigger host
   drag state (4 variants). Manual pointer test on macOS required before
   claiming drag works; fallback is menu-only moving (already implemented).

## 5. Phased plan

- **P1 parity core**: metadata-backed group assignment (+ legacy migration),
  activity-time sorting with unread>running>rest rank, unread marks (panel-owned),
  archived toggle + File away, header button, `/group` command, delete-group
  → parent semantics, folder validation on save.
- **P2 group settings**: definitions store (default folder + context text,
  100k cap), new-session-in-group with model inheritance, subagent expansion.
- **P3 agent tools**: `session_groups_list/current/create/move/remove/archive`
  via `AddMcpTool`; subagent resolves to root session's group.
- **P4 context**: composer-pill visibility of group context; injection only if
  Rune grows a hook (or fork decision).

## 6. Edge cases (from source behavior)

- Empty/whitespace folder name → invalid, no group created.
- Rename to an existing sibling path → subtree merge semantics must be defined
  (source rebases by prefix; verify no duplicate paths after rename).
- Delete a group with subgroups: sessions of the whole subtree go to the
  deleted group's parent, subgroup folders disappear with it.
- Subagent session filed/moved: acts on its root session's group.
- Opening a session clears only its panel unread mark, not native state.
- Archived sessions: hidden by default in search/list unless toggled;
  agent `list` excludes them unless asked.
- Folder created for a path whose ancestors don't exist: implicit ancestors
  appear in the tree (source `withAncestors`).
- Quitting mid-drag / plugin reload mid-drag: host cancels drag state
  (ClearPlugin); no half-applied moves.

## 7. Acceptance criteria

Per feature phase, on the stand (headless snap + scripted flows + clean
`session-folders` log) and one manual pass on macOS for pointer-only paths
(drag, right-click menu position):
- P1: group assignment survives app restart and plugin reinstall (metadata);
  ordering and unread dots behave per §1; archive toggle hides/shows archived;
  `/group` files the routed session; header button lists groups.
- P2: new session in a group lands in the resolved folder with the expected
  model; subagent rows expand/collapse; expansion forgotten after restart.
- P3: each agent tool round-trips against panel state.
- P4: context visibility affordance/health check documented; injection marked
  blocked until Rune API supports it.

See SPEC.md for the implemented-feature checklist and known limitations.
