const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

const GROUP = "session-folders-session";
const PANEL = "main";

function nameOf(p) {
    const s = String(p || "");
    return s.slice(s.lastIndexOf("/") + 1);
}

function parentPathOf(p) {
    const s = String(p || "");
    const i = s.lastIndexOf("/");
    return i < 0 ? undefined : s.slice(0, i);
}

function expandHome(p, home) {
    if (!home) return p;
    if (p === "~") return home;
    if (p.startsWith("~/")) return home + p.slice(1);
    return p;
}

function normPath(input) {
    const parts = String(input || "").split("/").map((p) => p.trim()).filter(Boolean);
    return parts.length ? parts.join("/") : "";
}

function basename(p) {
    const m = String(p || "").match(/([^/\\]+)[/\\]*$/);
    return m ? m[1] : String(p || "");
}

function fmtTime(ms) {
    if (ms == null || ms === "") return "";
    const t = typeof ms === "string" ? Date.parse(ms) : ms;
    if (!t || t !== t) return "";
    const d = new Date(t);
    const now = new Date();
    const pad = (n) => (n < 10 ? "0" : "") + n;
    const hm = pad(d.getHours()) + ":" + pad(d.getMinutes());
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (sameDay) return hm;
    const y = new Date(now.getTime() - 86400000);
    if (d.getFullYear() === y.getFullYear() && d.getMonth() === y.getMonth() && d.getDate() === y.getDate()) return "yesterday " + hm;
    return pad(d.getDate()) + "." + pad(d.getMonth() + 1);
}
function state(store, sid) {
    const all = store.Value("state", {}).Get() || {};
    const s = all[sid] || { folder: "", tags: [] };
    return { folder: s.folder || "", tags: s.tags || [] };
}

function write(store, sid, patch) {
    const all = Object.assign({}, store.Value("state", {}).Get() || {});
    const cur = all[sid] || { folder: "", tags: [] };
    all[sid] = Object.assign({}, cur, patch);
    store.Value("state", {}).Set(all);
}

function foldersOf(store) {
    const all = store.Value("state", {}).Get();
    const out = new Set();
    for (const sid of Object.keys(all)) {
        const f = (all[sid].folder || "").trim();
        if (f) out.add(f);
    }
    return Array.from(out).sort((a, b) => a.localeCompare(b));
}

function treeOf(store) {
    const groups = store.Value("groups", []).Get() || [];
    const root = new Map();
    for (const g of groups) {
        const clean = String(g).split("/").map((s) => s.trim()).filter(Boolean);
        if (!clean.length) continue;
        let level = root;
        for (const part of clean) {
            if (!level.has(part)) level.set(part, new Map());
            level = level.get(part);
        }
    }
    return root;
}

function descendants(root, path) {
    let level = root;
    for (const part of path.split("/")) {
        level = level && level.get(part);
        if (!level) return new Set();
    }
    const out = new Set([path]);
    const walk = (map, prefix) => {
        for (const [name, child] of map) {
            const p = prefix + "/" + name;
            out.add(p);
            walk(child, p);
        }
    };
    walk(level, path);
    return out;
}

module.exports = plugin.defineWindow((ctx) => {
    const Sessions = ctx.GetService("Sessions");
    const Layout = ctx.GetService("Layout");
    const Tabs = ctx.GetService("Tabs");
    const Server = ctx.GetService("Server");
    const System = ctx.GetService("System");
    const Process = ctx.GetService("Process");
    const Dialog = ctx.GetService("Dialog");
    const Menu = ctx.GetService("Menu");
    const Store = ctx.GetService("Store");

    const search = ctx.CreateEditor("");
    const nameEd = ctx.CreateEditor("");
    const dirEd = ctx.CreateEditor("");
    const ctxEd = ctx.CreateEditor("");
    let editorState = null;
    let dlgError = "";
    let homeCache = null;
    const bump = ctx.CreateSignal();
    const collapsed = Store.Value("collapsed", {});
    const queryMem = Store.Memory("query", "");

    const prevBusy = {};
    Sessions.Changed.Connect((sess) => {
        if (sess && sess.id) {
            const prev = prevBusy[sess.id];
            prevBusy[sess.id] = !!sess.busy;
            if (prev && !sess.busy) {
                const routed = Sessions.Routed();
                if (!routed || routed.id !== sess.id) addUnread(sess.id);
            }
        }
        bump.Fire();
    });
    Sessions.RoutedChanged.Connect(() => {
        const routed = Sessions.Routed();
        if (routed) removeUnread(routed.id);
        bump.Fire();
    });

    const metaChecked = {};

    function sessions() {
        const list = Sessions.List() || [];
        const roots = list.filter((s) => !s.parentId);
        for (const s of roots) maybeImport(s);
        return roots;
    }

    function maybeImport(s) {
        const key = (s.serverId || "") + "/" + s.id;
        if (metaChecked[key]) return;
        metaChecked[key] = 1;
        if (state(Store, s.id).folder) return;
        (async () => {
            try {
                const res = await Server.RequestAsync("GET", "/api/session/" + s.id, undefined, s.serverId ? { server: s.serverId } : undefined);
                if (!res || !res.ok) return;
                const data = res.json && res.json.data ? res.json.data : res.json;
                const meta = data && data.metadata;
                if (!meta) return;
                const g = (meta["session-groups"] && meta["session-groups"].group) || (meta["session-folders"] && meta["session-folders"].folder);
                const path = g && normPath(g);
                if (!path) return;
                const groups = (Store.Value("groups", []).Get() || []).slice();
                if (!groups.includes(path)) { groups.push(path); Store.Value("groups", []).Set(groups); }
                writeLocal(s.id, { folder: path });
                bump.Fire();
            } catch (e) {}
        })();
    }

    function mirrorMeta(sid, folder) {
        const sess = Sessions.Get(sid);
        const server = sess && sess.serverId ? { server: sess.serverId } : undefined;
        (async () => {
            try {
                const res = await Server.RequestAsync("GET", "/api/session/" + sid, undefined, server);
                const data = res && res.ok ? (res.json && res.json.data ? res.json.data : res.json) : null;
                const meta = Object.assign({}, data && data.metadata ? data.metadata : {});
                if (folder) meta["session-groups"] = { group: folder }; else delete meta["session-groups"];
                delete meta["session-folders"];
                await Server.RequestAsync("PATCH", "/api/session/" + sid, { metadata: meta }, server);
            } catch (e) {}
        })();
    }

    function writeLocal(sid, patch) {
        write(Store, sid, patch);
        if (patch && "folder" in patch) mirrorMeta(sid, patch.folder);
    }

    function addUnread(sid) {
        const cur = Store.Value("unread", []).Get() || [];
        if (!cur.includes(sid)) Store.Value("unread", []).Set(cur.concat([sid]));
    }

    function removeUnread(sid) {
        const cur = Store.Value("unread", []).Get() || [];
        if (cur.includes(sid)) Store.Value("unread", []).Set(cur.filter((x) => x !== sid));
    }

    function getDefs() { return Store.Value("definitions", {}).Get() || {}; }

    function setDef(path, def) {
        const defs = Object.assign({}, getDefs());
        if (def && (def.directory || def.context)) defs[path] = def; else delete defs[path];
        Store.Value("definitions", {}).Set(defs);
    }

    function resolveDefFolder(path) {
        const defs = getDefs();
        for (let cur = path; cur; cur = parentPathOf(cur)) {
            const d = defs[cur] && defs[cur].directory;
            if (d) return { directory: d, from: cur };
        }
        return null;
    }

    function contextChainFor(path) {
        const defs = getDefs();
        const chain = [];
        for (let cur = path; cur; cur = parentPathOf(cur)) {
            const t = defs[cur] && defs[cur].context;
            if (t) chain.unshift({ path: cur, text: t });
        }
        return chain;
    }

    function addGroup(path) {
        const groups = (Store.Value("groups", []).Get() || []).slice();
        if (!groups.includes(path)) { groups.push(path); Store.Value("groups", []).Set(groups); }
    }

    function groupExists(path) {
        const groups = Store.Value("groups", []).Get() || [];
        if (groups.includes(path)) return true;
        if (getDefs()[path]) return true;
        const all = Store.Value("state", {}).Get() || {};
        return Object.keys(all).some((sid) => all[sid].folder === path);
    }

    async function homeDir() {
        if (homeCache != null) return homeCache;
        try {
            const r = await Process.RunAsync({ program: "/usr/bin/printenv", args: ["HOME"] });
            homeCache = r && r.ok ? String(r.stdout || "").trim() : "";
        } catch (e) { homeCache = ""; }
        return homeCache;
    }

    function openGroupEditor(opts) {
        editorState = {
            current: opts.current || undefined,
            parent: opts.parent || undefined,
            fileSessionId: opts.fileSessionId || undefined,
        };
        dlgError = "";
        const def = opts.current ? (getDefs()[opts.current] || {}) : {};
        nameEd.SetText(opts.current ? nameOf(opts.current) : "");
        dirEd.SetText(def.directory || "");
        ctxEd.SetText(def.context || "");
        Dialog.Open("group-editor", {});
    }

    function setDlgError(msg) {
        dlgError = msg;
        bump.Fire();
    }

    async function saveGroupEditor() {
        const st = editorState;
        if (!st) return;
        const rawName = nameEd.Text().trim();
        if (!rawName) { setDlgError("Give the group a name."); return; }
        if (st.current && rawName.includes("/")) { setDlgError("A group name can't contain /."); return; }
        const parent = st.current ? parentPathOf(st.current) : st.parent;
        const path = normPath(parent ? parent + "/" + rawName : rawName);
        if (!path) { setDlgError("Give the group a name."); return; }
        if (!st.current && groupExists(path)) { setDlgError("A group named " + nameOf(path) + " already exists."); return; }
        const contextText = ctxEd.Text().trim();
        if (contextText.length > 100000) { setDlgError("The context is too long: keep it under 100,000 characters."); return; }
        let directory;
        const dirRaw = dirEd.Text().trim();
        if (dirRaw) {
            const expanded = expandHome(dirRaw, await homeDir());
            let ok = false;
            try {
                const res = await Process.RunAsync({ program: "test", args: ["-d", expanded] });
                ok = !!(res && res.ok);
            } catch (e) {}
            if (!ok) { setDlgError("Folder does not exist: " + dirRaw); return; }
            directory = expanded;
        }
        if (st.current && st.current !== path) {
            const oldDef = getDefs()[st.current];
            renameFolder(st.current, path);
            if (oldDef) setDef(path, oldDef);
            setDef(st.current, undefined);
        }
        addGroup(path);
        setDef(path, { directory, context: contextText || undefined });
        if (st.fileSessionId) writeLocal(st.fileSessionId, { folder: path });
        editorState = null;
        dlgError = "";
        Dialog.Close();
        bump.Fire();
    }

    function renderGroupEditor(view, props) {
        const st = editorState;
        if (!st) return null;
        const parentPath = st.current ? parentPathOf(st.current) : st.parent;
        const inherited = resolveDefFolder(parentPath);
        const inheritedText = inherited ? inherited.directory + ", from " + nameOf(inherited.from) : "the home folder";
        const chain = contextChainFor(parentPath);
        const label = (t) => ui.text(t, { size: 11, weight: "semibold", color: "text-weak" });
        const children = [
            ui.text(st.current ? "Edit group" : "New group", { size: 15, weight: "semibold", color: "text-strong" }),
            label("Name"),
            ui.field({ key: "ge-name", editor: nameEd, placeholder: "Work/Client" }),
            label("Default folder"),
            ui.field({ key: "ge-dir", editor: dirEd, placeholder: inheritedText }),
            ui.text("New sessions start in " + inheritedText + " unless this group sets its own folder.", { size: 11, color: "text-faint" }),
            label("Context"),
            ui.field({ key: "ge-ctx", editor: ctxEd, multiline: true, placeholder: "Context added to every message in this group's sessions…" }),
        ];
        if (chain.length) children.push(ui.text("It comes after the context of " + chain.map((e) => e.path).join(", then ") + ".", { size: 11, color: "text-faint" }));
        if (dlgError) children.push(ui.text(dlgError, { size: 12, color: "danger" }));
        children.push(ui.row({ key: "ge-actions", gap: 8, align: "center" }, [
            ui.spacer({ key: "ge-sp", grow: 1 }),
            ui.button({ key: "ge-cancel", text: "Cancel", variant: "ghost", onPress: view.Handler(() => { editorState = null; Dialog.Close(); }) }),
            ui.button({ key: "ge-save", text: st.current ? "Save" : "Create group", onPress: view.Handler(() => saveGroupEditor()) }),
        ]));
        return ui.col({ key: "ge-root", gap: 10, pad: 16 }, children);
    }

    function sortList(list, unreadSet) {
        const rank = (s) => (unreadSet && unreadSet.has(s.id) ? 0 : s.busy ? 1 : 2);
        return list.slice().sort((a, b) => rank(a) - rank(b) || (b.updated || 0) - (a.updated || 0));
    }

    function letterOf(s) {
        const base = basename(s.directory || "");
        const ch = base ? base.charAt(0).toUpperCase() : "S";
        return ch || "S";
    }

    function statusOf(s) {
        if (s.busy) return "busy";
        if (s.status === "waiting-permission" || s.status === "waiting-question") return "attention";
        if (s.status === "error") return "error";
        return "";
    }

    function sideRow(view, s, depth, withMenu) {
        const st = state(Store, s.id);
        const title = s.title || "Session";
        const tags = st.tags.length ? st.tags.map((t) => "#" + t).join(" ") : "";
        const routed = Sessions.Routed();
        const isRouted = !!(routed && routed.id === s.id);
        const status = statusOf(s);
        const children = [
            ui.box({ key: "av:" + s.id, w: 16, h: 16, radius: 4, fill: "surface-2", center: true, shrink: false }, [
                ui.text(letterOf(s), { size: 10, weight: "semibold", color: "text-base" }),
            ]),
            ui.text(title, { key: "t:" + s.id, size: 12, weight: "medium", color: isRouted ? "text-strong" : "text-muted", fadeOut: true, shrink: true, minW: 0, grow: 1 }),
        ];
        if (tags) children.push(ui.text(tags, { key: "tg:" + s.id, size: 10, color: "text-faint" }));
        if (status === "busy") children.push(ui.loader({ key: "ld:" + s.id, size: 12 }));
        else if (status) children.push(ui.box({ key: "dt:" + s.id, w: 6, h: 6, radius: 3, fill: status === "error" ? "danger" : "accent", shrink: false }));
        if (withMenu) children.push(ui.iconButton({ key: "m:" + s.id, icon: "outline-dots", label: "Menu", size: 12, onPress: view.Handler(() => openMenu(s)) }));
        return ui.dragItem({ group: GROUP, data: s.id, label: title, key: "s:" + s.id }, [
            ui.frame({ key: "sr:" + s.id, direction: "row", px: 8 + depth * 12, h: 28, gap: 8, align: "center", hover: "surface-hover", selected: isRouted, radius: 6, cursor: "pointer", onPress: view.Handler(() => Tabs.Open({ sessionId: s.id, server: s.serverId })), onContextMenu: view.Handler((ev) => openMenu(s, ev && ev.x, ev && ev.y)) }, children),
        ]);
    }

    function render(view, props) {
        bump.Version();
        collapsed.Get();
        Store.Value("state", {}).Get();
        const q = (queryMem.Get() || search.Text() || "").toLowerCase();
        const all = sessions();
        const unreadSet = new Set(Store.Value("unread", []).Get() || []);
        const folders = foldersOf(Store);
        const tree = treeOf(Store);
        const col = collapsed.Get() || {};
        const byId = {};
        for (const s of all) byId[s.id] = s;

        const rows = [];
        const seen = new Set();
        const pushSession = (s, indent) => {
            if (seen.has(s.id)) return;
            seen.add(s.id);
            rows.push(sideRow(view, s, 0, true));
        };

        const matches = (s) => {
            if (!q) return true;
            const st = state(Store, s.id);
            const hay = [s.title || "", s.directory || "", st.folder, st.tags.join(" ")].join(" ").toLowerCase();
            return hay.includes(q);
        };

        const header = ui.row({ key: "head", px: 8, py: 6, gap: 6, align: "center" }, [
            ui.field({ key: "q", editor: search, placeholder: "Поиск", icon: "magnifying-glass", clearable: true, grow: 1 }),
            ui.button({ key: "newf", text: "+ Folder", size: "small", variant: "ghost", onPress: view.Handler(async () => {
                const routed = Sessions.Routed();
                openGroupEditor({ fileSessionId: routed ? routed.id : undefined });
            }) }),
        ]);

        const body = [];
        const walk = (map, prefix, depth) => {
            for (const [name, child] of map) {
                const path = prefix ? prefix + "/" + name : name;
                const key = "g:" + path;
                const isCol = !!col[path];
                const mine = all.filter((s) => {
                    const f = state(Store, s.id).folder;
                    return f === path || descendants(tree, path).has(f);
                });
                const shown = mine.filter(matches);
                const count = isCol ? mine.length : shown.length;
                body.push(
                    ui.dropZone({ key: "dz:" + path, group: GROUP, onDrop: view.Handler((ev) => {
                        const sid = ev && ev.data;
                        if (sid) { writeLocal( sid, { folder: path }); bump.Fire(); }
                    }) }, [
                        ui.row({ key, px: 8 + depth * 14, py: 4, gap: 6, align: "center", hover: "surface-hover" }, [
                            ui.iconButton({ key: "ch:" + path, icon: isCol ? "chevron-right" : "chevron-down", label: isCol ? "Expand" : "Collapse", size: 12, onPress: view.Handler(() => {
                                const next = Object.assign({}, collapsed.Get() || {});
                                next[path] = !next[path];
                                collapsed.Set(next);
                                bump.Fire();
                            }) }),
                            ui.text(count ? name + "  ·  " + count : name, { size: 12, weight: "semibold", color: "text-strong", fadeOut: true, shrink: true, minW: 0, grow: 1 }),
                            ui.iconButton({ key: "gm:" + path, icon: "outline-dots", label: "Menu", size: 12, onPress: view.Handler(() => openGroupMenu(path)) }),
                        ]),
                    ])
                );
                if (!isCol) {
                    for (const s of sortList(shown, unreadSet)) pushSession(s, depth + 1);
                    walk(child, path, depth + 1);
                }
            }
        };
        walk(tree, "", 0);

        const rest = all.filter((s) => !seen.has(s.id) && matches(s) && !state(Store, s.id).folder);
        if (rest.length) {
            body.push(
                ui.dropZone({ key: "dz-ungrouped", group: GROUP, onDrop: view.Handler((ev) => {
                    const sid2 = ev && ev.data;
                    if (sid2) { writeLocal( sid2, { folder: "" }); bump.Fire(); }
                }) }, [
                    ui.text("Ungrouped", { key: "ungrouped", size: 11, weight: "semibold", color: "text-weak", px: 8, py: 6 }),
                ])
            );
            for (const s of sortList(rest, unreadSet)) pushSession(s, 0);
        }
        if (!all.length) {
            body.push(ui.text("No sessions yet", { key: "empty", size: 12, color: "text-weak", px: 8, py: 8 }));
        }

        return ui.col({ key: "root", grow: 1, gap: 2 }, [
            header,
            ui.divider({ key: "div" }),
            ui.col({ key: "list", grow: 1, gap: 0 }, body),
        ]);
    }

    function openMenu(sess, mx, my) {
        const st = state(Store, sess.id);
        const items = [];
        items.push({ id: "open", label: "Open" });
        const folders = foldersOf(Store);
        for (const f of folders) {
            items.push({ id: "move:" + f, label: (st.folder === f ? "✓ " : "") + f });
        }
        items.push({ separator: true });
        items.push({ id: "newfolder", label: "New folder…" });
        items.push({ id: "tags", label: "Tags…" });
        const isUn = (Store.Value("unread", []).Get() || []).includes(sess.id);
        items.push({ id: isUn ? "mark-read" : "mark-unread", label: isUn ? "Mark as read" : "Mark as unread" });
        items.push({ id: "rename", label: "Rename…" });
        items.push({ id: "copy", label: "Copy session ID" });
        items.push({ separator: true });
        items.push({ id: "archive", label: "Archive" });
        items.push({ id: "delete", label: "Delete…" });
        if (st.folder) items.push({ id: "unfile", label: "Remove from folder" });
        Menu.OpenAsync(Object.assign({ items, label: "Session" }, (mx != null ? { x: mx, y: my } : {}))).then((id) => {
            if (!id) return;
            if (id === "open") Tabs.Open({ sessionId: sess.id, server: sess.serverId });
            else if (id.startsWith("move:")) { writeLocal( sess.id, { folder: id.slice(5) }); bump.Fire(); }
            else if (id === "unfile") { writeLocal( sess.id, { folder: "" }); bump.Fire(); }
            else if (id === "newfolder") {
                openGroupEditor({ fileSessionId: sess.id });
            } else if (id === "tags") {
                Dialog.PromptAsync({ title: "Tags (comma-separated)", placeholder: st.tags.join(", ") }).then((text) => {
                    if (text == null) return;
                    const tags = text.split(",").map((t) => t.trim()).filter(Boolean);
                    writeLocal( sess.id, { tags });
                    bump.Fire();
                });
            }
            else if (id === "mark-unread") { addUnread(sess.id); bump.Fire(); }
            else if (id === "mark-read") { removeUnread(sess.id); bump.Fire(); }
            else if (id === "rename") {
                Dialog.PromptAsync({ title: "Rename session", placeholder: sess.title || "" }).then((name) => {
                    if (!name) return;
                    Server.RequestAsync("PATCH", "/api/session/" + sess.id, { title: name }, { server: sess.serverId }).then(() => bump.Fire()).catch(() => {});
                });
            } else if (id === "copy") {
                System.CopyText(sess.id);
            } else if (id === "archive") {
                Server.RequestAsync("PATCH", "/api/session/" + sess.id, { archived: true }, { server: sess.serverId }).then(() => bump.Fire()).catch(() => {});
            } else if (id === "delete") {
                Dialog.ConfirmAsync({ title: "Delete session?", message: sess.title || sess.id }).then((ok) => {
                    if (!ok) return;
                    Server.RequestAsync("DELETE", "/api/session/" + sess.id, undefined, { server: sess.serverId }).then(() => bump.Fire()).catch(() => {});
                });
            }
        });
    }

    function openGroupMenu(path) {
        Menu.OpenAsync({
            items: [
                { id: "edit", label: "Edit…" },
                { id: "subgroup", label: "New subgroup…" },
                { separator: true },
                { id: "delete", label: "Delete folder" },
            ],
            label: path,
        }).then((id) => {
            if (!id) return;
            if (id === "edit") {
                openGroupEditor({ current: path });
            } else if (id === "subgroup") {
                openGroupEditor({ parent: path });
            } else if (id === "delete") {
                Dialog.ConfirmAsync({ title: "Delete folder?", message: "Sessions will move to the parent folder, or Ungrouped. They are never deleted." }).then((ok) => {
                    if (!ok) return;
                    removeFolder(path);
                });
            }
        });
    }

    function renameFolder(oldPath, newPath) {
        const groups = (Store.Value("groups", []).Get() || []).map((g) => (g === oldPath || g.startsWith(oldPath + "/")) ? newPath + g.slice(oldPath.length) : g);
        const defs = getDefs();
        const newDefs = {};
        for (const k of Object.keys(defs)) {
            const nk = (k === oldPath || k.startsWith(oldPath + "/")) ? newPath + k.slice(oldPath.length) : k;
            newDefs[nk] = defs[k];
        }
        Store.Value("definitions", {}).Set(newDefs);
        Store.Value("groups", []).Set(groups);
        const all = Store.Value("state", {}).Get() || {};
        for (const sid of Object.keys(all)) {
            const f = all[sid].folder;
            if (f === oldPath || f.startsWith(oldPath + "/")) {
                writeLocal( sid, { folder: newPath + f.slice(oldPath.length) });
            }
        }
        bump.Fire();
    }

    function removeFolder(path) {
        const prefix = path + "/";
        const groups = (Store.Value("groups", []).Get() || []).filter((g) => {
            return !(g === path || g.startsWith(prefix));
        });
        Store.Value("groups", []).Set(groups);
        const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
        const all = Store.Value("state", {}).Get() || {};
        for (const sid of Object.keys(all)) {
            const f = all[sid].folder;
            if (f === path || f.startsWith(prefix)) writeLocal(sid, { folder: parent });
        }
        bump.Fire();
    }

    function renderSidebar(view, props) {
        Store.Value("state", {}).Get();
        Store.Value("groups", []).Get();
        collapsed.Get();
        bump.Version();
        const all = sessions();
        const unreadSet = new Set(Store.Value("unread", []).Get() || []);
        const tree = treeOf(Store);
        const col = collapsed.Get() || {};
        const body = [];

        const rowFor = (s, depth) => sideRow(view, s, depth, false);

        const walk = (map, prefix, depth) => {
            for (const [name, child] of map) {
                const path = prefix ? prefix + "/" + name : name;
                const key = "sb-g:" + path;
                const isCol = !!col[path];
                const mine = all.filter((s) => {
                    const f = state(Store, s.id).folder;
                    return f === path || descendants(tree, path).has(f);
                });
                body.push(
                    ui.dropZone({ key: "sb-dz:" + path, group: GROUP, onDrop: view.Handler((ev) => {
                        const sid2 = ev && ev.data;
                        if (sid2) { writeLocal( sid2, { folder: path }); bump.Fire(); }
                    }) }, [
                        ui.row({ key, px: 8 + depth * 12, py: 2, gap: 5, align: "center", hover: "surface-hover" }, [
                            ui.iconButton({ key: "sb-ch:" + path, icon: isCol ? "chevron-right" : "chevron-down", label: isCol ? "Expand" : "Collapse", size: 12, onPress: view.Handler(() => {
                                const next = Object.assign({}, collapsed.Get() || {});
                                next[path] = !next[path];
                                collapsed.Set(next);
                                bump.Fire();
                            }) }),
                            ui.text(mine.length ? name + "  ·  " + mine.length : name, { size: 12, weight: "semibold", color: "text-strong", fadeOut: true, shrink: true, minW: 0, grow: 1 }),
                            ui.iconButton({ key: "sb-gm:" + path, icon: "outline-dots", label: "Menu", size: 12, onPress: view.Handler(() => openGroupMenu(path)) }),
                        ]),
                    ])
                );
                if (!isCol) {
                    for (const s of sortList(mine, unreadSet)) body.push(rowFor(s, depth + 1));
                    walk(child, path, depth + 1);
                }
            }
        };
        walk(tree, "", 0);

        const rest = all.filter((s) => !state(Store, s.id).folder);
        const uCol = col["__ungrouped"] !== false;
        body.push(
          ui.dropZone({ key: "sb-ug-dz", group: GROUP, onDrop: view.Handler((ev) => {
            const sid2 = ev && ev.data;
            if (sid2) { writeLocal( sid2, { folder: "" }); bump.Fire(); }
          }) }, [
            ui.row({ key: "sb-ug-head", px: 8, py: 2, gap: 5, align: "center", hover: "surface-hover" }, [
                ui.iconButton({ key: "sb-ug-ch", icon: uCol ? "chevron-right" : "chevron-down", label: uCol ? "Expand" : "Collapse", size: 12, onPress: view.Handler(() => {
                    const next = Object.assign({}, collapsed.Get() || {});
                    next["__ungrouped"] = !uCol;
                    collapsed.Set(next);
                    bump.Fire();
                }) }),
                ui.text(rest.length ? "Ungrouped  ·  " + rest.length : "Ungrouped", { size: 12, weight: "semibold", color: "text-weak", grow: 1 }),
            ]),
          ])
        );
        if (!uCol) {
            for (const s of sortList(rest, unreadSet)) body.push(rowFor(s, 0));
        }

        const header = ui.row({ key: "sb-head", px: 8, py: 2, gap: 6, align: "center" }, [
            ui.text("Folders", { size: 11, weight: "semibold", color: "text-weak", grow: 1 }),
            ui.iconButton({ key: "sb-new", icon: "plus", label: "New folder", size: 12, onPress: view.Handler(async () => {
                const routed = Sessions.Routed();
                openGroupEditor({ fileSessionId: routed ? routed.id : undefined });
            }) }),
        ]);
        if (!all.length) return ui.col({ key: "sb-root", gap: 0, px: 2, py: 2 }, [header, ui.text("No sessions yet", { key: "sb-empty", size: 12, color: "text-weak", px: 8, py: 2 })]);
        return ui.col({ key: "sb-root", gap: 0, px: 2, py: 2 }, [header, ...body]);
    }
    search.Changed.Connect((text) => { queryMem.Set(text || ""); bump.Fire(); });
    nameEd.Submitted.Connect(() => saveGroupEditor());
    dirEd.Submitted.Connect(() => saveGroupEditor());


    ctx.AddSlot({
        id: "sidebar",
        at: "sidebar.section",
        order: 90,
        render: renderSidebar,
    });

    ctx.AddSlot({
        id: "header-group",
        at: "session.header",
        order: 50,
        render(view, props) {
            const routed = Sessions.Routed();
            if (!routed) return null;
            const st = state(Store, routed.id);
            return ui.button({ key: "hdr-group", text: st.folder || "Ungrouped", label: "Session group", size: "small", variant: "ghost", onPress: view.Handler(() => openMenu(routed)) });
        },
    });

    ctx.AddCommand({
        id: "group",
        title: "Session Folders: group session",
        slash: { name: "group" },
        run: async () => {
            const routed = Sessions.Routed();
            if (!routed) return;
            const name = await Dialog.PromptAsync({ title: "Move session to group", placeholder: state(Store, routed.id).folder || "Work/Client" });
            const path = normPath(name);
            if (!path) return;
            const groups = (Store.Value("groups", []).Get() || []).slice();
            if (!groups.includes(path)) { groups.push(path); Store.Value("groups", []).Set(groups); }
            writeLocal(routed.id, { folder: path });
            bump.Fire();
        },
    });

    ctx.AddDialog({
        id: "group-editor",
        title: "Group",
        size: "large",
        render: renderGroupEditor,
    });

    ctx.AddPanel({
        id: PANEL,
        title: "Session Folders",
        icon: "folder",
        order: 10,
        render,
    });

    ctx.AddCommand({
        id: "open",
        title: "Session Folders: show",
        slash: { name: "folders" },
        run: () => { Layout.OpenPanel(PANEL, {}); },
    });
});
