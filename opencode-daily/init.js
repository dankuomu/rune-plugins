// Сводка за день для Rune: три карточки в строку (сегодня / вчера / месяц),
// интерактивные пай-чарты долей (модели — донат, проекты — пай), состав токенов,
// холодный кеш и тренд. Части рисуются в ui.surface попиксельно, при наведении
// сегмент подсвечивается и показывается расход. Данные — RPC серверной части.

const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

const ACCENT = "#ff922b";
const COLORS = ["#ff6b6b", "#4dabf7", "#51cf66", "#ffd43b", "#9775fa", "#ff922b", "#22b8cf", "#f06595"];
const TOKEN_COLORS = {
    input: "#9dbefe",
    output: "#fab283",
    reasoning: "#9e99f7",
    cacheRead: "#8f8f8f",
    cacheWrite: "#fcd53a",
};
const CARD = { fill: "surface-1", radius: 12, pad: 12, gap: 8, border: "border-weak", borderWidth: 1 };
const PIE = 384;

function num(value) {
    return Number(value) || 0;
}

function money(value) {
    const n = num(value);
    if (n === 0) {
        return "$0.00";
    }
    if (n >= 100) {
        return "$" + n.toFixed(0);
    }
    if (n >= 1) {
        return "$" + n.toFixed(2);
    }
    return "$" + n.toFixed(3);
}

function compact(value) {
    const n = num(value);
    if (n >= 1e9) {
        return (n / 1e9).toFixed(1) + "B";
    }
    if (n >= 1e6) {
        return (n / 1e6).toFixed(1) + "M";
    }
    if (n >= 1e3) {
        return (n / 1e3).toFixed(1) + "k";
    }
    return String(Math.round(n));
}

function shortDate(date) {
    const parts = String(date || "").split("-");
    if (parts.length !== 3) {
        return String(date || "");
    }
    return parts[2] + "." + parts[1];
}

function clock(ms) {
    if (!ms) {
        return "";
    }
    const d = new Date(ms);
    return d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0");
}

function pct(part, total) {
    if (!total) {
        return 0;
    }
    return Math.round((part / total) * 1000) / 10;
}

function sectionTitle(text, note) {
    return ui.row({ w: "full", justify: "between", align: "center", gap: 8 }, [
        ui.text(text.toUpperCase(), { size: 10, weight: "medium", color: "text-weak" }),
        note ? ui.text(note, { size: 10, color: "text-weaker", noWrap: true }) : null,
    ]);
}

const colorMap = Object.create(null);
let colorSeq = 0;

function colorFor(name) {
    const key = String(name || "");
    if (!colorMap[key]) {
        colorMap[key] = COLORS[colorSeq % COLORS.length];
        colorSeq += 1;
    }
    return colorMap[key];
}

function dot(color, size) {
    return ui.box({ w: size || 8, h: size || 8, radius: (size || 8) / 2, fill: ui.hex(color) });
}

function stacked(parts, total, height) {
    const visible = parts.filter((p) => p.value > 0);
    if (total <= 0 || visible.length === 0) {
        return ui.box({ w: "full", h: height, radius: height / 2, fill: "surface-3" });
    }
    return ui.row({ w: "full", h: height, radius: height / 2, gap: 1, clip: true }, visible.map((p) =>
        ui.box({ w: Math.max(pct(p.value, total), 0.6) + "%", h: height, fill: ui.hex(p.color) }),
    ));
}

function miniRow(label, value, sub) {
    return ui.row({ w: "full", justify: "between", align: "end", gap: 4 }, [
        ui.text(label, { size: 9, color: "text-weaker", truncate: true, grow: 1 }),
        ui.row({ align: "center", gap: 2, shrink: true }, [
            ui.text(value, { size: 10, tabular: true, noWrap: true }),
            sub ? ui.text(sub, { size: 9, color: "text-weaker", tabular: true, noWrap: true }) : null,
        ]),
    ]);
}

function kpiCard(title, day, delta, selected, onSelect) {
    const tokens = (day && day.tokens) || {};
    const up = delta != null && delta >= 0;
    return ui.col({
        ...CARD,
        grow: 1,
        pad: 10,
        gap: 2,
        border: selected ? ui.hex(ACCENT) : "border-weak",
        borderWidth: selected ? 1.5 : 1,
        cursor: "pointer",
        hover: "surface-hover",
        onPress: onSelect,
    }, [
        ui.row({ w: "full", gap: 4, align: "center" }, [
            ui.box({ w: 3, h: 8, radius: 2, fill: selected ? ui.hex(ACCENT) : "surface-3" }),
            ui.text(title.toUpperCase(), { size: 9, color: selected ? "text-base" : "text-weak", truncate: true }),
        ]),
        ui.metric({ value: num(day && day.cost), text: money(day && day.cost), size: 17, weight: "semibold", tabular: true }),
        delta == null || Math.abs(delta) < 0.005
            ? ui.box({ h: 1 })
            : ui.text(
                  (up ? "▲" : "▼") + money(Math.abs(delta)) + " · " + (up ? "+" : "−") + Math.abs(pct(delta, num(day.cost) - num(delta))) + "%",
                  { size: 9, color: up ? "status-warning" : "status-success", tabular: true, noWrap: true },
              ),
        ui.col({ w: "full", gap: 2, mt: 3 }, [
            miniRow("Токены", compact(tokens.total)),
            miniRow("Хол. кеш", compact(tokens.cacheWrite)),
            miniRow("Активность", String((day && day.messages) || 0), "·" + ((day && day.sessions) || 0) + "с."),
        ]),
    ]);
}

function parseHex(color) {
    const h = String(color).replace("#", "");
    const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
    return {
        r: parseInt(full.slice(0, 2), 16) || 0,
        g: parseInt(full.slice(2, 4), 16) || 0,
        b: parseInt(full.slice(4, 6), 16) || 0,
    };
}

function lighten(color, k) {
    const c = parseHex(color);
    const m = (v) => Math.round(v + (255 - v) * k);
    return { r: m(c.r), g: m(c.g), b: m(c.b) };
}

module.exports = plugin.defineWindow((ctx) => {
    const Server = ctx.GetService("Server");
    const Layout = ctx.GetService("Layout");
    const Images = ctx.GetService("Images");
    const Theme = ctx.GetService("Theme");
    const changed = ctx.CreateSignal();

    let data = null;
    let error = "";
    let loading = false;
    let loadedAt = 0;
    let range = 7;
    let period = "today";
    const charts = {};
    const hoverText = {};
    const benchPages = { value: 0, fast: 0, top: 0, free: 0 };

    async function drawPie(key) {
        const st = charts[key];
        if (!st) {
            return;
        }
        const gen = (st.gen = (st.gen || 0) + 1);
        const size = PIE;
        const cx = size / 2;
        const cy = size / 2;
        const rOut = size / 2 - 3;
        const rOut2 = rOut * rOut;
        const rIn = st.donut ? rOut * 0.62 : 0;
        const rIn2 = rIn * rIn;
        const total = st.rows.reduce((s, r) => s + num(r.cost), 0) || 1;
        const twoPi = Math.PI * 2;
        let cursor = 0;
        const segs = st.rows.map((r, i) => {
            const span = (num(r.cost) / total) * twoPi;
            const gap = Math.min(0.04, span * 0.4);
            const a0 = cursor + gap / 2;
            const a1 = cursor + span - gap / 2;
            cursor += span;
            return { a0, a1, color: r.color || COLORS[i % COLORS.length] };
        });
        st.base = segs.map((s) => parseHex(s.color));
        st.light = segs.map((s) => lighten(s.color, 0.3));
        st.bg = st.bg || parseHex(Theme.Resolve("surface-1"));
        const idx = st.idx;
        const alpha = st.alpha;
        for (let y = 0; y < size; y += 1) {
            if (y % 64 === 0) {
                await task.wait(0);
                if (st.gen !== gen) {
                    return;
                }
            }
            for (let x = 0; x < size; x += 1) {
                const i = y * size + x;
                let cov = 0;
                for (let sy = 0; sy < 2; sy += 1) {
                    const py = y + 0.25 + sy * 0.5 - cy;
                    for (let sx = 0; sx < 2; sx += 1) {
                        const px = x + 0.25 + sx * 0.5 - cx;
                        const rr = px * px + py * py;
                        if (rr <= rOut2 && rr >= rIn2) {
                            cov += 1;
                        }
                    }
                }
                alpha[i] = cov;
                if (cov === 0) {
                    idx[i] = 255;
                    continue;
                }
                const ang = (Math.atan2(x + 0.5 - cx, -(y + 0.5 - cy)) + twoPi) % twoPi;
                let seg = 255;
                for (let k = 0; k < segs.length; k += 1) {
                    if (ang >= segs[k].a0 && ang < segs[k].a1) {
                        seg = k;
                        break;
                    }
                }
                idx[i] = seg;
            }
        }
        if (st.gen !== gen) {
            return;
        }
        paint(key);
    }

    function paint(key) {
        const st = charts[key];
        if (!st) {
            return;
        }
        const size = PIE;
        const buf = st.buf;
        const idx = st.idx;
        const bg = st.bg || { r: 28, g: 28, b: 30 };
        for (let i = 0; i < size * size; i += 1) {
            const seg = idx[i];
            const o = i * 4;
            const cov = st.alpha[i];
            if (seg === 255 || cov === 0) {
                buf[o] = bg.r;
                buf[o + 1] = bg.g;
                buf[o + 2] = bg.b;
                buf[o + 3] = 255;
                continue;
            }
            const c = seg === st.hovered ? st.light[seg] : st.base[seg];
            const k = cov / 4;
            buf[o] = Math.round(c.r * k + bg.r * (1 - k));
            buf[o + 1] = Math.round(c.g * k + bg.g * (1 - k));
            buf[o + 2] = Math.round(c.b * k + bg.b * (1 - k));
            buf[o + 3] = 255;
        }
        Images.UpdateRgba(st.surface, buf, size, size);
    }

    async function buildPie(key, rows, donut) {
        const previous = charts[key];
        const surface = previous && previous.surface ? previous.surface : Images.CreateSurface(PIE, PIE);
        if (surface == null) {
            return null;
        }
        charts[key] = {
            surface,
            rows,
            donut,
            hovered: -1,
            buf: previous && previous.buf ? previous.buf : new Uint8Array(PIE * PIE * 4),
            idx: previous && previous.idx ? previous.idx : new Uint8Array(PIE * PIE),
            alpha: previous && previous.alpha ? previous.alpha : new Uint8Array(PIE * PIE),
        };
        hoverText[key] = "";
        await drawPie(key);
        return surface;
    }

    function pieHover(key) {
        return (event) => {
            const st = charts[key];
            if (!st || st.rows.length === 0) {
                return;
            }
            const nx = num(event.nx);
            const ny = num(event.ny);
            const dx = nx - 0.5;
            const dy = ny - 0.5;
            const r = Math.hypot(dx, dy) * 2;
            const total = st.rows.reduce((s, rr) => s + num(rr.cost), 0) || 1;
            const twoPi = Math.PI * 2;
            let cursor = 0;
            let idx = -1;
            let inside = r <= 1 && (!st.donut || r >= 0.62);
            if (inside) {
                const a = (Math.atan2(dx, -dy) + twoPi) % twoPi;
                for (let i = 0; i < st.rows.length; i += 1) {
                    const span = (num(st.rows[i].cost) / total) * twoPi;
                    const gap = Math.min(0.04, span * 0.4);
                    const a0 = cursor + gap / 2;
                    const a1 = cursor + span - gap / 2;
                    cursor += span;
                    if (a >= a0 && a < a1) {
                        idx = i;
                        break;
                    }
                }
            }
            if (idx === st.hovered) {
                return;
            }
            st.hovered = idx;
            paint(key);
            const row = idx >= 0 ? st.rows[idx] : null;
            hoverText[key] = row ? row.name + " · " + money(row.cost) + " · " + pct(num(row.cost), total) + "%" : "";
            changed.Fire();
        };
    }

    async function refresh() {
        if (loading) {
            return;
        }
        loading = true;
        changed.Fire();
        try {
            const res = await Server.RpcAsync("opencode-daily", "summary", { refresh: true });
            if (res.ok && res.json && res.json.output) {
                data = res.json.output;
                error = "";
                loadedAt = Date.now();
                const models = (data.models || []).map((m) => ({
                    name: m.name || m.modelID || m.id,
                    sub: m.provider || m.providerID || "",
                    cost: m.costToday ?? m.cost,
                }));
                const projects = ((data.today && data.today.projects) || []).map((p) => ({
                    name: p.name,
                    sub: p.sessions ? p.sessions + " сес." : "",
                    cost: p.cost,
                }));
                await buildPeriodPies();
            } else {
                error = res.error || "HTTP " + res.status;
            }
        } catch (err) {
            error = String((err && err.message) || err);
        }
        loading = false;
        changed.Fire();
    }

    function periodDay() {
        if (!data) {
            return null;
        }
        return period === "yesterday" ? data.yesterday : period === "month" ? data.month : data.today;
    }

    function periodRows() {
        const d = periodDay();
        if (!d) {
            return { models: [], projects: [] };
        }
        const models = (d.models || []).map((m) => ({
            name: m.name || m.id,
            sub: m.provider || "",
            cost: m.cost,
            color: colorFor(m.name || m.id),
        }));
        const projects = (d.projects || []).map((p) => ({
            name: p.name,
            sub: p.sessions ? p.sessions + " сес." : "",
            cost: p.cost,
            color: colorFor(p.name),
        }));
        return { models, projects };
    }

    async function buildPeriodPies() {
        const rows = periodRows();
        if (rows.models.length) {
            await buildPie("models", rows.models, true);
        } else {
            charts.models = null;
        }
        if (rows.projects.length) {
            await buildPie("projects", rows.projects, false);
        } else {
            charts.projects = null;
        }
        hoverText.models = "";
        hoverText.projects = "";
    }

    function setBenchPage(key, delta) {
        const next = (benchPages[key] || 0) + delta;
        if (next < 0) {
            return;
        }
        benchPages[key] = next;
        changed.Fire();
    }

    async function setPeriod(key) {
        if (period === key) {
            return;
        }
        period = key;
        await buildPeriodPies();
        changed.Fire();
    }

    function setRange(next) {
        if (next === range) {
            return;
        }
        range = next;
        changed.Fire();
    }

    function openPanel() {
        Layout.TogglePanel("summary");
        void refresh();
    }

    ctx.AddCommand({
        id: "open",
        title: "Сводка за день",
        description: "Деньги, токены, кеш и модели OpenRouter за сегодня и вчера",
        keywords: "daily cost tokens cache openrouter деньги токены кеш тренд",
        group: "Сводка",
        bind: "mod+shift+d",
        slash: { name: "daily" },
        run: openPanel,
    });

    function legendRow(row, index, total, meta) {
        const share = pct(num(row.cost), total);
        return ui.row({ w: "full", justify: "between", align: "center", gap: 8, py: 3 }, [
            ui.row({ align: "center", gap: 7, grow: 1 }, [
                dot(row.color || COLORS[index % COLORS.length]),
                ui.col({ gap: 1, grow: 1 }, [
                    ui.text(row.name, { size: 11, truncate: true }),
                    row.sub ? ui.text(row.sub, { size: 9, color: "text-weaker", truncate: true }) : null,
                ]),
            ]),
            ui.col({ align: "end", gap: 1 }, [
                ui.text(meta(row), { size: 11, tabular: true, noWrap: true }),
                ui.text(share + "%", { size: 9, color: "text-weaker", tabular: true, noWrap: true }),
            ]),
        ]);
    }

    function chartBlock(title, note, rows, emptyText, meta, donut, key) {
        const total = rows.reduce((sum, r) => sum + num(r.cost), 0);
        const surface = charts[key] && charts[key].surface;
        const caption = hoverText[key] || (donut ? "наведите, чтобы увидеть расход" : "");
        return ui.col({ ...CARD, gap: 8, grow: 1 }, [
            sectionTitle(title, note),
            rows.length === 0
                ? ui.text(emptyText, { size: 11, color: "text-weaker" })
                : ui.box({ w: 120, h: 120, align: "center", justify: "center" }, [
                      surface
                          ? ui.surface({ image: surface, w: 120, h: 120, onPointerMove: pieHover(key) })
                          : ui.box({ w: 120, h: 120, radius: 60, fill: "surface-3" }),
                  ]),
            ui.text(caption, { size: 9, color: "text-weaker", truncate: true, noWrap: true }),
            ...rows.map((r, i) => legendRow(r, i, total, meta)),
        ]);
    }

    function tokenBlock(tokens) {
        const total =
            num(tokens.input) + num(tokens.output) + num(tokens.reasoning) + num(tokens.cacheRead) + num(tokens.cacheWrite);
        const parts = [
            { label: "вход", value: num(tokens.input), color: TOKEN_COLORS.input },
            { label: "выход", value: num(tokens.output), color: TOKEN_COLORS.output },
            { label: "рассужд.", value: num(tokens.reasoning), color: TOKEN_COLORS.reasoning },
            { label: "кеш чтение", value: num(tokens.cacheRead), color: TOKEN_COLORS.cacheRead },
            { label: "кеш запись", value: num(tokens.cacheWrite), color: TOKEN_COLORS.cacheWrite },
        ];
        return ui.col({ ...CARD, gap: 7 }, [
            sectionTitle("Состав токенов", compact(total) + " с кешем"),
            stacked(parts, total, 10),
            ui.row({ w: "full", gap: 12, wrap: true }, parts.map((p) =>
                p.value > 0
                    ? ui.row({ align: "center", gap: 5 }, [
                          dot(p.color),
                          ui.text(p.label, { size: 10, color: "text-weak", noWrap: true }),
                          ui.text(compact(p.value), { size: 10, color: "text-base", tabular: true, noWrap: true }),
                      ])
                    : null,
            )),
        ]);
    }

    function cacheBlock(cache) {
        const read = num(cache.readToday);
        const write = num(cache.writeToday);
        const total = read + write;
        const share = pct(read, total);
        return ui.col({ ...CARD, gap: 7 }, [
            ui.row({ w: "full", justify: "between", align: "end" }, [
                ui.text("ХОЛОДНЫЙ КЕШ", { size: 10, weight: "medium", color: "text-weak" }),
                ui.text(share + "%", { size: 13, weight: "semibold", tabular: true }),
            ]),
            stacked(
                [
                    { label: "чтение", value: read, color: ACCENT },
                    { label: "запись", value: write, color: TOKEN_COLORS.cacheWrite },
                ],
                total,
                10,
            ),
            miniRow("чтение из кеша", compact(read), share + "% кеша"),
            miniRow("запись в кеш", compact(write), pct(write, total) + "% кеша"),
        ]);
    }

    function trendBlock(trend) {
        const days = (trend || []).slice(-range);
        const max = Math.max(...days.map((d) => num(d.cost)), 0.0001);
        const total = days.reduce((sum, d) => sum + num(d.cost), 0);
        return ui.col({ ...CARD, gap: 8 }, [
            ui.row({ w: "full", justify: "between", align: "center", gap: 8 }, [
                ui.row({ align: "center", gap: 8 }, [
                    ui.text("ТРЕНД РАСХОДОВ", { size: 10, weight: "medium", color: "text-weak" }),
                    ui.text(money(total), { size: 10, color: "text-weaker", tabular: true }),
                ]),
                ui.row({ align: "center", gap: 4 }, [
                    ui.button({ text: "7д", size: "small", variant: range === 7 ? "neutral" : "ghost", onPress: () => setRange(7) }),
                    ui.button({ text: "30д", size: "small", variant: range === 30 ? "neutral" : "ghost", onPress: () => setRange(30) }),
                ]),
            ]),
            ui.row({ w: "full", h: 60, gap: 3, align: "end" }, days.map((d) => {
                const value = num(d.cost);
                const height = Math.max(value > 0 ? 2 : 1, Math.round((value / max) * 60));
                const isToday = d.date === (data && data.today ? data.today.date : "");
                return ui.col({ grow: 1, h: 60, justify: "end" }, [
                    ui.box({
                        w: "full",
                        h: height,
                        radius: 2,
                        fill: ui.hex(isToday ? ACCENT : "#6b6b6b"),
                        opacity: isToday ? 1 : value > 0 ? 0.5 : 0.25,
                    }),
                ]);
            })),
            ui.row({ w: "full", justify: "between" }, [
                ui.text(shortDate(days[0] && days[0].date), { size: 9, color: "text-weaker", tabular: true }),
                ui.text(shortDate(days[days.length - 1] && days[days.length - 1].date), {
                    size: 9,
                    color: "text-weaker",
                    tabular: true,
                }),
            ]),
        ]);
    }

    function stripProvider(name) {
        return String(name || "")
            .replace(/^[^:]+:\s*/, "")
            .replace(/\s*\(free\)\s*$/i, "");
    }

    function benchCol(title, rows, valueOf, key) {
        const size = 5;
        const pages = Math.max(1, Math.ceil(rows.length / size));
        const page = Math.min(benchPages[key] || 0, pages - 1);
        const slice = rows.slice(page * size, page * size + size);
        return ui.col({ gap: 4, grow: 1 }, [
            ui.text(title.toUpperCase(), { size: 9, color: "text-weak", noWrap: true }),
            ...slice.map((r) =>
                ui.row({ w: "full", justify: "between", align: "center", gap: 6 }, [
                    ui.text(stripProvider(r.name || r.id), { size: 10, truncate: true, grow: 1 }),
                    ui.text(valueOf(r), { size: 10, color: "text-weak", tabular: true, noWrap: true }),
                ]),
            ),
            pages > 1
                ? ui.row({ w: "full", justify: "between", align: "center", gap: 4, mt: 2 }, [
                      ui.button({
                          text: "‹",
                          size: "small",
                          variant: "ghost",
                          disabled: page === 0,
                          onPress: () => setBenchPage(key, -1),
                      }),
                      ui.text(page + 1 + " / " + pages, { size: 9, color: "text-weaker", tabular: true }),
                      ui.button({
                          text: "›",
                          size: "small",
                          variant: "ghost",
                          disabled: page >= pages - 1,
                          onPress: () => setBenchPage(key, 1),
                      }),
                  ])
                : null,
        ]);
    }

    function price(v) {
        const n = num(v);
        if (n === 0) {
            return "0";
        }
        return n >= 10 ? "$" + n.toFixed(0) : n >= 1 ? "$" + n.toFixed(2) : "$" + n.toFixed(3);
    }

    function modelPrice(r) {
        return price(r.pin) + " | " + price(r.pout) + " | " + (r.q == null ? "—" : r.q);
    }

    function openrouterBlock(openrouter) {
        if (!openrouter) {
            return null;
        }
        const bench = openrouter.bench;
        const free = bench ? bench.free || [] : openrouter.free || [];
        const cols = [];
        if (bench) {
            cols.push(benchCol("Лучший баланс", bench.value || [], (r) => modelPrice(r), "value"));
            cols.push(benchCol("Быстрые · дешёвые", bench.fast || [], (r) => modelPrice(r), "fast"));
            cols.push(benchCol("Наилучшие по AA", bench.top || [], (r) => modelPrice(r), "top"));
            cols.push(benchCol("Бесплатные", free, (r) => modelPrice(r), "free"));
        } else if (free.length > 0) {
            cols.push(benchCol("Бесплатные модели", free, (r) => modelPrice(r), "free"));
        }
        if (cols.length === 0) {
            return null;
        }
        return ui.col({ ...CARD, gap: 10 }, [
            sectionTitle("OpenRouter", bench ? bench.count + " моделей" : ""),
            ui.row({ w: "full", gap: 14, align: "start" }, [cols[0], cols[1] || null]),
            cols.length > 2 ? ui.row({ w: "full", gap: 14, align: "start" }, cols.slice(2)) : null,
            ui.text("$ за 1M: вход | выход | AA.", { size: 9, color: "text-weaker" }),
        ]);
    }

    ctx.AddPanel({
        id: "summary",
        title: "Сводка",
        description: "Деньги, токены и модели",
        width: 400,
        render: (view, props) =>
            view.Memo("summary", changed.Version() + "|" + props.width, () => {
                const body = [];
                if (error) {
                    body.push(ui.text("Не удалось получить сводку: " + error, { size: 11, color: "status-danger" }));
                }
                if (data) {
                    body.push(
                        ui.row({ w: "full", gap: 8, align: "stretch" }, [
                            kpiCard("Сегодня · " + shortDate(data.today && data.today.date), data.today, data.delta && data.delta.cost, period === "today", () => setPeriod("today")),
                            kpiCard("Вчера · " + shortDate(data.yesterday && data.yesterday.date), data.yesterday, null, period === "yesterday", () => setPeriod("yesterday")),
                            kpiCard("Месяц · с " + shortDate(data.month && data.month.date), data.month, null, period === "month", () => setPeriod("month")),
                        ]),
                    );
                    const pr = periodRows();
                    body.push(
                        ui.row({ w: "full", gap: 8, align: "stretch" }, [
                            chartBlock("Расход по моделям", pr.models.length + " мод.", pr.models, "Пусто", (m) => money(m.cost), true, "models"),
                            chartBlock("Расход по проектам", pr.projects.length + " пр.", pr.projects, "Пусто", (p) => money(p.cost), false, "projects"),
                        ]),
                    );
                    body.push(tokenBlock((data.today && data.today.tokens) || {}));
                    body.push(cacheBlock(data.cache || {}));
                    body.push(trendBlock(data.trend));
                    const or = openrouterBlock(data.openrouter);
                    if (or) {
                        body.push(or);
                    }
                } else if (!error) {
                    body.push(ui.text(loading ? "Считаю…" : "Данных пока нет", { size: 11, color: "text-weaker" }));
                }
                return ui.col({ w: "full", h: "full", pad: 14, gap: 16, fill: "bg-base", scrollY: true }, [
                    ui.row({ w: "full", justify: "between", align: "center", gap: 8 }, [
                        ui.col({ gap: 1 }, [
                            ui.text("Сводка за день", { size: 14, weight: "semibold" }),
                            ui.text(loadedAt ? "обновлено " + clock(loadedAt) : "не загружено", {
                                size: 10,
                                color: "text-weaker",
                            }),
                        ]),
                        ui.button({
                            text: loading ? "Обновляю…" : "Обновить",
                            size: "small",
                            variant: "ghost",
                            disabled: loading,
                            onPress: () => refresh(),
                        }),
                    ]),
                    ...body,
                ]);
            }),
    });

    task.spawn(refresh);
});
