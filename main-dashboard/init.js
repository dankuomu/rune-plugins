const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");
const agg = require("./aggregate");

const PANEL = "main";
const RANGES = [
    { id: "today", label: "Today" },
    { id: "7d", label: "7d" },
    { id: "30d", label: "30d" },
    { id: "all", label: "All" },
];

function money(n) { return "$" + (n >= 100 ? n.toFixed(0) : n >= 1 ? n.toFixed(2) : n.toFixed(3)); }
function compact(n) {
    if (n >= 1e9) return (n / 1e9).toFixed(1) + "B";
    if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
    return String(Math.round(n));
}
function pct(fr) { return Math.round(fr * 100) + "%"; }
function deltaText(cur, prev) {
    if (!prev || prev.cost <= 0) return "";
    const d = ((cur - prev) / prev) * 100;
    return (d >= 0 ? " + " : " ") + d.toFixed(0) + "% prev";
}

module.exports = plugin.defineWindow((ctx) => {
    const Sessions = ctx.GetService("Sessions");
    const Layout = ctx.GetService("Layout");
    const Tabs = ctx.GetService("Tabs");
    const Server = ctx.GetService("Server");
    const Store = ctx.GetService("Store");

    const bump = ctx.CreateSignal();
    const rangeVal = Store.Value("range", "7d");
    let data = null;
    let dataSource = "api";
    let state = "idle";

    function load() {
        if (state === "loading") return;
        state = "loading";
        bump.Fire();
        (async () => {
            const all = [];
            let cursor = null;
            for (let page = 0; page < 20; page++) {
                let path = "/api/session?limit=200&archived=false";
                if (cursor) path += "&cursor=" + encodeURIComponent(cursor);
                const res = await Server.RequestAsync("GET", path, null, { timeout: 15 });
                if (!res || !res.ok) throw new Error("session list failed");
                const body = res.json || {};
                const arr = Array.isArray(body) ? body : (body.data || []);
                for (const s of arr) all.push(s);
                cursor = body.cursor && body.cursor.next;
                if (!cursor || !arr.length) break;
            }
            data = all.filter((x) => !x.parentID);
            dataSource = "api";
            state = "ready";
        })().catch(() => {
            const list = Sessions.List() || [];
            data = list.filter((x) => !x.parentId).map((x) => ({
                id: x.id, title: x.title, cost: x.cost || 0,
                tokens: { input: (x.usage || {}).input || 0, output: (x.usage || {}).output || 0, reasoning: (x.usage || {}).reasoning || 0, cache: { read: (x.usage || {}).cacheRead || 0, write: (x.usage || {}).cacheWrite || 0 } },
                model: { id: x.modelId || x.usageModelId || "?", providerID: x.providerId || x.usageProviderId || "?" },
                time: { updated: x.updated || x.created || 0 }, location: { directory: x.directory || "" },
            }));
            dataSource = "list";
            state = data.length ? "ready" : "error";
        }).then(() => bump.Fire());
    }

    Sessions.Changed.Connect(() => bump.Fire());

    function bar(view, key, label, frac, valueText) {
        const f = Math.max(0.002, Math.min(1, frac || 0));
        return ui.row({ key, gap: 8, align: "center", py: 1 }, [
            ui.text(label, { key: key + ":l", size: 12, color: "text-muted", w: 118, fadeOut: true, shrink: true }),
            ui.row({ key: key + ":tr", w: "full", h: 8, radius: 2, fill: "surface-3", clip: true, grow: 1 }, [
                ui.box({ key: key + ":f", h: 8, grow: f, fill: "surface-inverse" }),
                ui.spacer({ key: key + ":s", grow: Math.max(0, 1 - f) }),
            ]),
            ui.text(valueText, { key: key + ":v", size: 12, color: "text-strong", w: 118 }),
        ]);
    }

    function section(kids, key, title, rows) {
        kids.push(ui.text(title, { key: key + ":t", size: 12, weight: "semibold", color: "text-strong", pt: 6, pb: 2 }));
        for (const r of rows) kids.push(r);
    }

    function render(view, props) {
        bump.Version();
        const range = rangeVal.Get() || "7d";
        if (state === "idle") load();
        const head = [ui.text("Main", { key: "h:t", size: 15, weight: "semibold", color: "text-strong", grow: 1 })];
        for (const r of RANGES) {
            head.push(ui.button({ key: "rng:" + r.id, text: r.label, size: "small", variant: range === r.id ? "primary" : "ghost", onPress: view.Handler(() => { rangeVal.Set(r.id); bump.Fire(); }) }));
        }
        head.push(ui.button({ key: "refresh", text: "Refresh", size: "small", variant: "ghost", onPress: view.Handler(() => load()) }));
        const header = ui.row({ key: "head", gap: 6, align: "center" }, head);

        if (state === "loading" || state === "idle") {
            return ui.col({ key: "root", grow: 1, px: 12, py: 10, gap: 8 }, [header, ui.row({ key: "ld", center: true, py: 24 }, [ui.loader({ key: "ld:i" })])]);
        }
        if (state === "error" || !data) {
            return ui.col({ key: "root", grow: 1, px: 12, py: 10, gap: 8 }, [
                header,
                ui.text("Could not load sessions from the local server.", { key: "err", size: 12, color: "text-muted" }),
                ui.button({ key: "retry", text: "Retry", size: "small", onPress: view.Handler(() => load()) }),
            ]);
        }

        const rep = agg.buildReport(data, range, Date.now());
        const sm = rep.summary;
        if (!sm.sessions) {
            return ui.col({ key: "root", grow: 1, px: 12, py: 10, gap: 8 }, [header, ui.text("No sessions in this period.", { key: "empty", size: 12, color: "text-muted" })]);
        }

        const kids = [header];
        const kpi = (key, label, value, sub) => ui.col({ key, gap: 1 }, [
            ui.text(label, { key: key + ":l", size: 10, color: "text-faint" }),
            ui.text(value, { key: key + ":v", size: 15, weight: "semibold", color: "text-strong" }),
            ...(sub ? [ui.text(sub, { key: key + ":s", size: 10, color: "text-muted" })] : []),
        ]);
        kids.push(ui.row({ key: "kpi", gap: 18, align: "start", pt: 4 }, [
            kpi("k:cost", "SPEND", money(sm.cost) + deltaText(sm.cost, rep.prev && rep.prev.cost), null),
            kpi("k:sess", "SESSIONS", String(sm.sessions), null),
            kpi("k:in", "TOKENS IN", compact(sm.tokens.input), "out " + compact(sm.tokens.output)),
            kpi("k:cache", "CACHE HIT", pct(sm.cacheHit), "read " + compact(sm.tokens.cacheRead)),
            kpi("k:per1m", "$ / 1M TOKENS", money(sm.per1M), null),
        ]));
        kids.push(ui.divider({ key: "d1" }));

        const maxOf = (rows, f) => rows.reduce((m, r) => Math.max(m, f(r)), 0) || 1;
        if (rep.byDay.length > 1) {
            const mx = maxOf(rep.byDay, (r) => r.cost);
            section(kids, "day", "Spend by day", rep.byDay.map((r) => bar(view, "day:" + r.key, r.label, r.cost / mx, money(r.cost) + " · " + r.sessions + " sess")));
        }
        if (rep.byModel.length) {
            const mx = maxOf(rep.byModel, (r) => r.cost);
            section(kids, "model", "By model", rep.byModel.map((r) => bar(view, "m:" + r.key, r.key.slice(r.key.indexOf("/") + 1), r.cost / mx, money(r.cost) + " · hit " + pct(r.cacheHit))));
        }
        if (rep.byProvider.length) {
            const mx = maxOf(rep.byProvider, (r) => r.cost);
            section(kids, "prov", "By provider", rep.byProvider.map((r) => bar(view, "p:" + r.key, r.key, r.cost / mx, money(r.cost))));
        }
        if (rep.byProject.length) {
            const mx = maxOf(rep.byProject, (r) => r.cost);
            section(kids, "proj", "By project", rep.byProject.map((r) => bar(view, "pr:" + r.key, r.key, r.cost / mx, money(r.cost) + " · " + r.sessions)));
        }
        if (rep.top.length) {
            const list = Sessions.List() || [];
            const byId = {};
            for (const s of list) byId[s.id] = s;
            const rows = rep.top.map((t) => {
                const live = byId[t.id];
                return ui.frame({ key: "top:" + t.id, direction: "row", px: 8, h: 28, gap: 8, align: "center", hover: "surface-hover", radius: 6, cursor: "pointer", onPress: view.Handler(() => Tabs.Open({ sessionId: t.id, server: live && live.serverId })) }, [
                    ui.text(t.title, { key: "top:t:" + t.id, size: 12, color: "text-muted", fadeOut: true, shrink: true, minW: 0, grow: 1 }),
                    ui.text(t.project, { key: "top:p:" + t.id, size: 11, color: "text-faint" }),
                    ui.text(money(t.cost), { key: "top:c:" + t.id, size: 12, weight: "semibold", color: "text-strong" }),
                ]);
            });
            section(kids, "top", "Top sessions by spend", rows);
        }

        kids.push(ui.text((dataSource === "list" ? "Server API unavailable — tokens are last-step only, spend is cumulative. " : "") + "Cache read " + compact(sm.tokens.cacheRead) + " · write " + compact(sm.tokens.cacheWrite) + " · reasoning " + compact(sm.tokens.reasoning) + ". Totals attributed to the last-update day; providers, not API keys.", { key: "foot", size: 10, color: "text-faint", pt: 6, wrap: true }));
        return ui.col({ key: "root", grow: 1, px: 12, py: 10, gap: 4 }, kids);
    }

    ctx.AddPanel({
        id: PANEL,
        title: "Main",
        icon: "status",
        order: 5,
        render,
    });

    ctx.AddCommand({
        id: "open",
        title: "Main: show dashboard",
        slash: { name: "main" },
        run: () => { Layout.OpenPanel(PANEL, {}); },
    });
});
