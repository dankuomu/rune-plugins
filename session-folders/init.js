const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

const GROUP = "session-folders-session";
const PANEL = "main";

function basename(p) {
    const m = String(p || "").match(/([^/\\]+)[/\\]*$/);
    return m ? m[1] : String(p || "");
}

function fmtTime(ms) {
    if (!ms) return "";
    const d = new Date(ms);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    if (sameDay) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return "вчера";
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

function state(store, sid) {
    const all = store.Value("state", {});
    const s = all[sid] || { folder: "", tags: [] };
    return { folder: s.folder || "", tags: s.tags || [] };
}

function write(store, sid, patch) {
    const all = Object.assign({}, store.Value("state", {}));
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
    const Dialog = ctx.GetService("Dialog");
    const Menu = ctx.GetService("Menu");
    const Store = ctx.GetService("Store");
    const Tasks = ctx.GetService("Tasks");

    const search = ctx.CreateEditor("");
    const bump = ctx.CreateSignal();
    const collapsed = Store.Value("collapsed", {});
    const queryMem = Store.Memory("query", "");

    Sessions.Changed.Connect(() => bump.Fire());

    function sessions() {
        const list = Sessions.List() || [];
        return list.filter((s) => !s.parentId);
    }

    function render(view, props) {
        bump.Get();
        collapsed.Get();
        Store.Value("state", {}).Get();
        const q = (queryMem.Get() || search.Text() || "").toLowerCase();
        const all = sessions();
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
            const st = state(Store, s.id);
            const title = s.title || "Сессия";
            const tags = st.tags.length ? st.tags.map((t) => "#" + t).join(" ") : "";
            const meta = [basename(s.directory), fmtTime(s.updated || s.created), tags].filter(Boolean).join(" · ");
            const label = [title, meta].filter(Boolean).join("  ");
            rows.push(
                ui.dragItem({ group: GROUP, data: s.id, label, key: "s:" + s.id }, [
                    ui.row({ key: "sr:" + s.id, px: 8, py: 3, gap: 6, hover: "surface-hovered", cursor: "pointer", onPress: ui_handler(s) }, [
                        ui.col({ grow: 1, minW: 0, gap: 1 }, [
                            ui.text(title, { size: 12, weight: "medium", color: "text-strong", fadeOut: true, shrink: true, minW: 0 }),
                            ui.text(meta, { size: 10, color: "text-weak", fadeOut: true, shrink: true, minW: 0 }),
                        ]),
                        ui.iconButton({ key: "m:" + s.id, icon: "ellipsis", size: 12, onPress: ui_handler(s, "menu") }),
                    ]),
                ])
            );
            function ui_handler(sess, kind) {
                return view.Handler(() => {
                    if (kind === "menu") {
                        openMenu(sess);
                    } else {
                        Tabs.Open({ sessionId: sess.id, server: sess.serverId });
                    }
                });
            }
        };

        const matches = (s) => {
            if (!q) return true;
            const st = state(Store, s.id);
            const hay = [s.title || "", s.directory || "", st.folder, st.tags.join(" ")].join(" ").toLowerCase();
            return hay.includes(q);
        };

        const header = ui.row({ key: "head", px: 8, py: 6, gap: 6, align: "center" }, [
            ui.field({ key: "q", editor: search, placeholder: "Поиск", icon: "search", clearable: true, grow: 1 }),
            ui.button({ key: "newf", text: "+ Папка", size: "small", variant: "ghost", onPress: view.Handler(async () => {
                const name = await Dialog.PromptAsync({ title: "Новая папка", placeholder: "Работа/Клиент" });
                if (!name) return;
                const groups = (Store.Value("groups", []).Get() || []).slice();
                if (!groups.includes(name)) groups.push(name);
                Store.Value("groups", []).Set(groups);
                const sid = Sessions.Routed() && Sessions.Routed().id;
                if (sid) write(Store, sid, { folder: name });
                bump.Fire();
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
                        if (sid) { write(Store, sid, { folder: path }); bump.Fire(); }
                    }) }, [
                        ui.row({ key, px: 8 + depth * 14, py: 4, gap: 6, align: "center", hover: "surface-hovered" }, [
                            ui.iconButton({ key: "ch:" + path, icon: isCol ? "chevron-right" : "chevron-down", size: 12, onPress: view.Handler(() => {
                                const next = Object.assign({}, collapsed.Get() || {});
                                next[path] = !next[path];
                                collapsed.Set(next);
                                bump.Fire();
                            }) }),
                            ui.text(count ? name + "  ·  " + count : name, { size: 12, weight: "semibold", color: "text-strong", fadeOut: true, shrink: true, minW: 0, grow: 1 }),
                            ui.iconButton({ key: "gm:" + path, icon: "ellipsis", size: 12, onPress: view.Handler(() => openGroupMenu(path)) }),
                        ]),
                    ])
                );
                if (!isCol) {
                    for (const s of shown) pushSession(s, depth + 1);
                    walk(child, path, depth + 1);
                }
            }
        };
        walk(tree, "", 0);

        const rest = all.filter((s) => !seen.has(s.id) && matches(s) && !state(Store, s.id).folder);
        if (rest.length) {
            body.push(ui.text("Без папки", { key: "ungrouped", size: 11, weight: "semibold", color: "text-weak", px: 8, py: 6 }));
            for (const s of rest) pushSession(s, 0);
        }
        if (!all.length) {
            body.push(ui.text("Сессий пока нет", { key: "empty", size: 12, color: "text-weak", px: 8, py: 8 }));
        }

        return ui.col({ key: "root", grow: 1, gap: 2 }, [
            header,
            ui.divider({ key: "div" }),
            ui.col({ key: "list", grow: 1, gap: 0 }, body),
        ]);
    }

    function openMenu(sess) {
        const st = state(Store, sess.id);
        const items = [];
        items.push({ id: "open", label: "Открыть" });
        const folders = foldersOf(Store);
        for (const f of folders) {
            items.push({ id: "move:" + f, label: (st.folder === f ? "✓ " : "") + f });
        }
        items.push({ separator: true });
        items.push({ id: "newfolder", label: "Новая папка…" });
        items.push({ id: "tags", label: "Теги…" });
        if (st.folder) items.push({ id: "unfile", label: "Убрать из папки" });
        Menu.OpenAsync({ items, label: "Сессия" }).then((id) => {
            if (!id) return;
            if (id === "open") Tabs.Open({ sessionId: sess.id, server: sess.serverId });
            else if (id.startsWith("move:")) { write(Store, sess.id, { folder: id.slice(5) }); bump.Fire(); }
            else if (id === "unfile") { write(Store, sess.id, { folder: "" }); bump.Fire(); }
            else if (id === "newfolder") {
                Dialog.PromptAsync({ title: "Новая папка", placeholder: "Работа/Клиент" }).then((name) => {
                    if (!name) return;
                    const groups = (Store.Value("groups", []).Get() || []).slice();
                    if (!groups.includes(name)) groups.push(name);
                    Store.Value("groups", []).Set(groups);
                    write(Store, sess.id, { folder: name });
                    bump.Fire();
                });
            } else if (id === "tags") {
                Dialog.PromptAsync({ title: "Теги (через запятую)", placeholder: st.tags.join(", ") }).then((text) => {
                    if (text == null) return;
                    const tags = text.split(",").map((t) => t.trim()).filter(Boolean);
                    write(Store, sess.id, { tags });
                    bump.Fire();
                });
            }
        });
    }

    function openGroupMenu(path) {
        Menu.OpenAsync({
            items: [
                { id: "rename", label: "Переименовать…" },
                { id: "delete", label: "Удалить папку" },
            ],
            label: path,
        }).then((id) => {
            if (!id) return;
            if (id === "rename") {
                Dialog.PromptAsync({ title: "Переименовать папку", placeholder: path }).then((name) => {
                    if (!name) return;
                    renameFolder(path, name);
                });
            } else if (id === "delete") {
                Dialog.ConfirmAsync({ title: "Удалить папку?", message: "Сессии из неё не удалятся, просто станут без папки." }).then((ok) => {
                    if (!ok) return;
                    removeFolder(path);
                });
            }
        });
    }

    function renameFolder(oldPath, newPath) {
        const groups = (Store.Value("groups", []).Get() || []).map((g) => g === oldPath ? newPath : g);
        Store.Value("groups", []).Set(groups);
        const all = Store.Value("state", {}).Get() || {};
        for (const sid of Object.keys(all)) {
            const f = all[sid].folder;
            if (f === oldPath || f.startsWith(oldPath + "/")) {
                write(Store, sid, { folder: newPath + f.slice(oldPath.length) });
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
        const all = Store.Value("state", {}).Get() || {};
        for (const sid of Object.keys(all)) {
            const f = all[sid].folder;
            if (f === path || f.startsWith(prefix)) write(Store, sid, { folder: "" });
        }
        bump.Fire();
    }

    function renderSidebar(view, props) {
        Store.Value("state", {}).Get();
        Store.Value("groups", []).Get();
        collapsed.Get();
        const all = sessions();
        const tree = treeOf(Store);
        const col = collapsed.Get() || {};
        const body = [];
        const walk = (map, prefix, depth) => {
            for (const [name, child] of map) {
                const path = prefix ? prefix + "/" + name : name;
                const isCol = !!col[path];
                const mine = all.filter((s) => {
                    const f = state(Store, s.id).folder;
                    return f === path || descendants(tree, path).has(f);
                });
                body.push(
                    ui.dropZone({ key: "sb-dz:" + path, group: GROUP, onDrop: view.Handler((ev) => {
                        const sid2 = ev && ev.data;
                        if (sid2) { write(Store, sid2, { folder: path }); bump.Fire(); }
                    }) }, [
                        ui.row({ key: "sb-g:" + path, px: 8 + depth * 12, py: 3, gap: 5, align: "center", hover: "surface-hovered" }, [
                            ui.iconButton({ key: "sb-ch:" + path, icon: isCol ? "chevron-right" : "chevron-down", size: 12, onPress: view.Handler(() => {
                                const next = Object.assign({}, collapsed.Get() || {});
                                next[path] = !next[path];
                                collapsed.Set(next);
                                bump.Fire();
                            }) }),
                            ui.text(mine.length ? name + "  \u00b7  " + mine.length : name, { size: 12, weight: "semibold", color: "text-strong", fadeOut: true, shrink: true, minW: 0, grow: 1 }),
                            ui.iconButton({ key: "sb-gm:" + path, icon: "ellipsis", size: 12, onPress: view.Handler(() => openGroupMenu(path)) }),
                        ]),
                    ])
                );
                if (!isCol) {
                    for (const s of mine) {
                        const st = state(Store, s.id);
                        const tags = st.tags.length ? st.tags.map((t) => "#" + t).join(" ") : "";
                        const title = s.title || "\u0421\u0435\u0441\u0441\u0438\u044f";
                        const meta = [basename(s.directory), fmtTime(s.updated || s.created), tags].filter(Boolean).join(" \u00b7 ");
                        body.push(
                            ui.dragItem({ group: GROUP, data: s.id, label: title + "  " + meta, key: "sb-s:" + s.id }, [
                                ui.row({ key: "sb-sr:" + s.id, px: 8 + (depth + 1) * 12, py: 2, gap: 6, hover: "surface-hovered", cursor: "pointer", onPress: view.Handler(() => Tabs.Open({ sessionId: s.id, server: s.serverId })) }, [
                                    ui.col({ grow: 1, minW: 0, gap: 1 }, [
                                        ui.text(title, { size: 12, color: "text-strong", fadeOut: true, shrink: true, minW: 0 }),
                                        ui.text(meta, { size: 10, color: "text-weak", fadeOut: true, shrink: true, minW: 0 }),
                                    ]),
                                ]),
                            ])
                        );
                    }
                    walk(child, path, depth + 1);
                }
            }
        };
        walk(tree, "", 0);
        const rest = all.filter((s) => !state(Store, s.id).folder);
        if (rest.length) {
            body.push(ui.text("Без папки", { key: "sb-ungrouped", size: 11, weight: "semibold", color: "text-weak", px: 8, py: 5 }));
            for (const s of rest) {
                const st = state(Store, s.id);
                const tags = st.tags.length ? st.tags.map((t) => "#" + t).join(" ") : "";
                const title = s.title || "Сессия";
                const meta = [basename(s.directory), fmtTime(s.updated || s.created), tags].filter(Boolean).join(" · ");
                body.push(
                    ui.dragItem({ group: GROUP, data: s.id, label: title + "  " + meta, key: "sb-u:" + s.id }, [
                        ui.row({ key: "sb-ur:" + s.id, px: 8, py: 2, gap: 6, hover: "surface-hovered", cursor: "pointer", onPress: view.Handler(() => Tabs.Open({ sessionId: s.id, server: s.serverId })) }, [
                            ui.col({ grow: 1, minW: 0, gap: 1 }, [
                                ui.text(title, { size: 12, color: "text-strong", fadeOut: true, shrink: true, minW: 0 }),
                                ui.text(meta, { size: 10, color: "text-weak", fadeOut: true, shrink: true, minW: 0 }),
                            ]),
                        ]),
                    ])
                );
            }
        }
        const header = ui.row({ key: "sb-head", px: 8, py: 4, gap: 6, align: "center" }, [
            ui.text("Папки", { size: 12, weight: "semibold", color: "text-weak", grow: 1 }),
            ui.iconButton({ key: "sb-new", icon: "plus", size: 12, onPress: view.Handler(async () => {
                const name = await Dialog.PromptAsync({ title: "Новая папка", placeholder: "Работа/Клиент" });
                if (!name) return;
                const groups = (Store.Value("groups", []).Get() || []).slice();
                if (!groups.includes(name)) groups.push(name);
                Store.Value("groups", []).Set(groups);
                const sid = Sessions.Routed() && Sessions.Routed().id;
                if (sid) write(Store, sid, { folder: name });
                bump.Fire();
            }) }),
        ]);
        if (!all.length) return ui.col({ key: "sb-root", gap: 0, px: 2, py: 4 }, [header, ui.text("Сессий пока нет", { key: "sb-empty", size: 12, color: "text-weak", px: 8, py: 4 })]);
        return ui.col({ key: "sb-root", gap: 0, px: 2, py: 4 }, [header, ...body]);
    }

    search.Changed.Connect((text) => { queryMem.Set(text || ""); bump.Fire(); });

    ctx.AddSlot({
        id: "sidebar",
        at: "sidebar.section",
        order: 90,
        render: renderSidebar,
    });

    ctx.AddPanel({
        id: PANEL,
        title: "Папки сессий",
        icon: "folder",
        order: 10,
        render,
    });

    ctx.AddCommand({
        id: "open",
        title: "Session Folders: показать",
        slash: { name: "folders" },
        run: () => { Layout.OpenPanel(PANEL, {}); },
    });
});
