function num(v) { const n = Number(v); return n && n === n ? n : 0; }

function tokensOf(s) {
    const t = s.tokens || {};
    const c = t.cache || {};
    return {
        input: num(t.input),
        output: num(t.output),
        reasoning: num(t.reasoning),
        cacheRead: num(t.cacheRead != null ? t.cacheRead : c.read),
        cacheWrite: num(t.cacheWrite != null ? t.cacheWrite : c.write),
    };
}

function totalTokens(t) { return t.input + t.output + t.reasoning + t.cacheRead + t.cacheWrite; }

function summarize(list) {
    const tokens = { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 };
    let cost = 0;
    for (const s of list) {
        cost += num(s.cost);
        const t = tokensOf(s);
        for (const k of Object.keys(tokens)) tokens[k] += t[k];
    }
    const denom = tokens.input + tokens.cacheRead + tokens.cacheWrite;
    const total = totalTokens(tokens);
    return {
        sessions: list.length,
        cost,
        tokens,
        totalTokens: total,
        cacheHit: denom > 0 ? tokens.cacheRead / denom : 0,
        per1M: total > 0 ? (cost / total) * 1e6 : 0,
    };
}

function group(list, keyFn) {
    const map = new Map();
    for (const s of list) {
        const key = keyFn(s);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(s);
    }
    const out = [];
    for (const [key, items] of map) {
        const sm = summarize(items);
        out.push({ key, cost: sm.cost, sessions: sm.sessions, tokens: sm.tokens, totalTokens: sm.totalTokens, cacheHit: sm.cacheHit });
    }
    out.sort((a, b) => b.cost - a.cost || b.totalTokens - a.totalTokens);
    return out;
}

function dayKey(ms) {
    const d = new Date(ms);
    const pad = (n) => (n < 10 ? "0" : "") + n;
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

function rangeStart(range, now) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    if (range === "today") return d.getTime();
    if (range === "7d") return d.getTime() - 6 * 86400000;
    if (range === "30d") return d.getTime() - 29 * 86400000;
    return 0;
}

function modelOf(s) {
    const m = s.model || {};
    const id = m.id || s.modelId || s.usageModelId || "?";
    const prov = m.providerID || m.providerId || s.providerId || s.usageProviderId || "?";
    return prov + "/" + id;
}
function providerOf(s) {
    const m = s.model || {};
    return m.providerID || m.providerId || s.providerId || s.usageProviderId || "?";
}
function projectOf(s) {
    const dir = (s.location && s.location.directory) || s.directory || "";
    const mm = String(dir).match(/([^/\\]+)[/\\]*$/);
    return mm ? mm[1] : String(dir || "?");
}
function updatedOf(s) { return num(s.time && s.time.updated) || num(s.updated) || 0; }

function buildReport(sessions, range, now) {
    const start = rangeStart(range, now);
    const cur = sessions.filter((s) => updatedOf(s) >= start);
    let prev = null;
    if (range !== "all") {
        const len = start - rangeStartPrev(range, now);
        const prevStart = start - len;
        prev = summarize(sessions.filter((s) => { const u = updatedOf(s); return u >= prevStart && u < start; }));
    }
    const byDayMap = new Map();
    for (const s of cur) {
        const k = dayKey(updatedOf(s));
        if (!byDayMap.has(k)) byDayMap.set(k, []);
        byDayMap.get(k).push(s);
    }
    const byDay = Array.from(byDayMap.keys()).sort().map((k) => {
        const sm = summarize(byDayMap.get(k));
        return { key: k, label: k.slice(8) + "." + k.slice(5, 7), cost: sm.cost, sessions: sm.sessions, totalTokens: sm.totalTokens };
    });
    const top = cur.slice().sort((a, b) => num(b.cost) - num(a.cost)).slice(0, 8)
        .map((s) => ({ id: s.id, title: s.title || "Session", cost: num(s.cost), tokens: tokensOf(s), project: projectOf(s) }));
    return {
        range,
        summary: summarize(cur),
        prev,
        byDay,
        byModel: group(cur, modelOf).slice(0, 8),
        byProvider: group(cur, providerOf).slice(0, 8),
        byProject: group(cur, projectOf).slice(0, 8),
        top,
    };
}

function rangeStartPrev(range, now) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    if (range === "today") return d.getTime() - 86400000;
    if (range === "7d") return d.getTime() - 13 * 86400000;
    if (range === "30d") return d.getTime() - 59 * 86400000;
    return 0;
}

module.exports = { tokensOf, totalTokens, summarize, group, buildReport, rangeStart, dayKey, modelOf, providerOf, projectOf, updatedOf };
