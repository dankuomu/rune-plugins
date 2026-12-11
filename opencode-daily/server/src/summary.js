/**
 * Pure aggregation for the daily summary. No SDK, no network, no globals other
 * than Date: it takes a flat list of assistant-message events and produces the
 * object the server returns over RPC.
 *
 * Event shape (filled by collect.js):
 *   { ts, sessionID, project, providerID, modelID,
 *     cost,
 *     tokens: { input, output, reasoning, cacheRead, cacheWrite } }
 */

export function num(v) {
  const n = typeof v === "number" ? v : Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Turns a timestamp that may arrive as ms, ISO string, Date or a DateTime into ms. */
export function toMs(v) {
  if (v == null) return 0
  if (typeof v === "number") return v
  if (typeof v === "string") {
    const n = Date.parse(v)
    return Number.isFinite(n) ? n : 0
  }
  if (typeof v === "object") {
    if (typeof v.epochMillis === "number") return v.epochMillis
    if (typeof v.toMillis === "function") return v.toMillis()
    if (v instanceof Date) return v.getTime()
  }
  return 0
}

function localParts(ms) {
  const d = new Date(ms)
  return { y: d.getFullYear(), m: d.getMonth(), d: d.getDate() }
}

export function dayKey(ms) {
  const { y, m, d } = localParts(ms)
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`
}

function startOfMonth(ms) {
  const { y, m } = localParts(ms)
  return new Date(y, m, 1).getTime()
}

function startOfDay(ms, offset = 0) {
  const { y, m, d } = localParts(ms)
  return new Date(y, m, d + offset).getTime()
}

function emptyTokens() {
  return { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
}

function emptyDay(date) {
  return {
    date,
    cost: 0,
    messages: 0,
    tokens: emptyTokens(),
    sessions: 0,
    models: [],
    projects: [],
  }
}

const PROVIDER_LABELS = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  deepseek: "DeepSeek",
  "x-ai": "xAI",
  xai: "xAI",
  qwen: "Qwen",
  meta: "Meta",
  mistral: "Mistral",
  cohere: "Cohere",
  amazon: "Amazon",
  nvidia: "NVIDIA",
  liquid: "Liquid",
  "z-ai": "Z.ai",
  zai: "Z.ai",
  tencent: "Tencent",
  upstage: "Upstage",
  thinkingmachines: "Thinking Machines",
  "thinking-machines": "Thinking Machines",
  "openrouter": "OpenRouter",
  xiaomi: "Xiaomi",
  baidu: "Baidu",
  moonshot: "Moonshot",
  minimax: "MiniMax",
}

function providerLabel(id) {
  if (!id) return "unknown"
  const key = String(id).toLowerCase()
  if (PROVIDER_LABELS[key]) return PROVIDER_LABELS[key]
  return String(id)
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Friendly label for a project/workspace directory. */
export function projectLabel(dir) {
  if (!dir) return "без проекта"
  const parts = String(dir).split(/[\\/]+/).filter(Boolean)
  let base = parts[parts.length - 1] || String(dir)
  if (UUID_RE.test(base)) base = `${base.slice(0, 8)}…`
  return base
}

function addToBucket(bucket, ev, tokens) {
  bucket.cost += ev.cost
  bucket.messages += 1
  bucket.tokens.input += tokens.input
  bucket.tokens.output += tokens.output
  bucket.tokens.reasoning += tokens.reasoning
  bucket.tokens.cacheRead += tokens.cacheRead
  bucket.tokens.cacheWrite += tokens.cacheWrite
  bucket.tokens.total += tokens.input + tokens.output + tokens.reasoning
  if (ev.sessionID) bucket.sessions.add(ev.sessionID)

  const mkey = `${ev.providerID || "unknown"}/${ev.modelID || "unknown"}`
  let m = bucket.models.get(mkey)
  if (!m) {
    m = {
      id: mkey,
      name: ev.modelID || "unknown",
      provider: providerLabel(ev.providerID),
      cost: 0,
      tokens: 0,
      calls: 0,
    }
    bucket.models.set(mkey, m)
  }
  m.cost += ev.cost
  m.tokens += tokens.input + tokens.output + tokens.reasoning
  m.calls += 1

  const pname = projectLabel(ev.project)
  let p = bucket.projects.get(pname)
  if (!p) {
    p = { name: pname, cost: 0, sessions: new Set() }
    bucket.projects.set(pname, p)
  }
  p.cost += ev.cost
  if (ev.sessionID) p.sessions.add(ev.sessionID)
}

function finalizeModels(map) {
  const rows = [...map.values()]
    .filter((r) => r.cost > 0)
    .sort((a, b) => b.cost - a.cost || b.tokens - a.tokens || a.name.localeCompare(b.name))
  const TOP = 7
  if (rows.length <= TOP) return rows
  const rest = rows.slice(TOP)
  const other = { id: "other", name: "прочие", provider: "", cost: 0, tokens: 0, calls: 0 }
  for (const r of rest) {
    other.cost += r.cost
    other.tokens += r.tokens
    other.calls += r.calls
  }
  return [...rows.slice(0, TOP), other]
}

function finalizeProjects(map) {
  const rows = [...map.values()]
    .map((p) => ({ name: p.name, cost: p.cost, sessions: p.sessions.size }))
    .filter((p) => p.cost > 0)
    .sort((a, b) => b.cost - a.cost || b.sessions - a.sessions || a.name.localeCompare(b.name))
  const TOP = 6
  if (rows.length <= TOP) return rows
  const rest = rows.slice(TOP)
  const other = { name: "прочие", cost: 0, sessions: 0 }
  for (const p of rest) {
    other.cost += p.cost
    other.sessions += p.sessions
  }
  return [...rows.slice(0, TOP), other]
}

function makeBucket() {
  return {
    cost: 0,
    messages: 0,
    tokens: emptyTokens(),
    sessions: new Set(),
    models: new Map(),
    projects: new Map(),
  }
}

function finalizeDay(date, bucket) {
  return {
    date,
    cost: bucket.cost,
    messages: bucket.messages,
    sessions: bucket.sessions.size,
    tokens: bucket.tokens,
    models: finalizeModels(bucket.models),
    projects: finalizeProjects(bucket.projects),
  }
}

/**
 * @param {Array} events assistant-message events (see top of file)
 * @param {object} extra { openrouter, balance, now }
 */
export function buildSummary(events, extra = {}) {
  const now = num(extra.now) || Date.now()
  const todayStart = startOfDay(now, 0)
  const yesterdayStart = startOfDay(now, -1)
  const monthStart = startOfMonth(now)
  const trendStart = startOfDay(now, -29)

  const todayBucket = makeBucket()
  const yesterdayBucket = makeBucket()
  const monthBucket = makeBucket()
  /** @type {Map<string, { cost:number, tokens:number, messages:number }>} */
  const dayTotals = new Map()

  for (const ev of events) {
    const ts = num(ev.ts)
    if (!ts) continue
    const t = ev.tokens ?? {}
    const tokens = {
      input: num(t.input),
      output: num(t.output),
      reasoning: num(t.reasoning),
      cacheRead: num(t.cacheRead),
      cacheWrite: num(t.cacheWrite),
    }
    const evCost = num(ev.cost)

    if (ts >= trendStart) {
      const key = dayKey(ts)
      let agg = dayTotals.get(key)
      if (!agg) {
        agg = { cost: 0, tokens: 0, messages: 0 }
        dayTotals.set(key, agg)
      }
      agg.cost += evCost
      agg.tokens += tokens.input + tokens.output + tokens.reasoning
      agg.messages += 1
    }

    if (ts >= monthStart) {
      addToBucket(monthBucket, ev, tokens)
    }

    if (ts >= todayStart) {
      addToBucket(todayBucket, ev, tokens)
    } else if (ts >= yesterdayStart) {
      addToBucket(yesterdayBucket, ev, tokens)
    }
  }

  const today = finalizeDay(dayKey(todayStart), todayBucket)
  const yesterday = finalizeDay(dayKey(yesterdayStart), yesterdayBucket)
  const month = finalizeDay(dayKey(monthStart), monthBucket)

  /** Last 30 local days, oldest first, zero-filled. */
  const trend = []
  for (let i = 29; i >= 0; i -= 1) {
    const ts = startOfDay(now, -i)
    const key = dayKey(ts)
    const agg = dayTotals.get(key)
    trend.push({
      date: key,
      cost: agg?.cost ?? 0,
      tokens: agg?.tokens ?? 0,
      messages: agg?.messages ?? 0,
    })
  }

  // Legacy flat model rows keep the terminal dialog and older callers working.
  const models = [...todayBucket.models.values()]
    .filter((r) => r.calls > 0)
    .sort((a, b) => b.cost - a.cost || b.tokens - a.tokens || a.name.localeCompare(b.name))
    .slice(0, 12)
    .map((r) => ({
      providerID: r.id.split("/")[0],
      modelID: r.id.split("/").slice(1).join("/"),
      costToday: r.cost,
      costYesterday: 0,
      tokensToday: r.tokens,
      tokensYesterday: 0,
      callsToday: r.calls,
      callsYesterday: 0,
    }))

  const openrouter = extra.openrouter ?? { free: [], total: 0, bench: null }
  const balance = extra.balance ?? null

  const delta = {
    cost: today.cost - yesterday.cost,
    tokens: today.tokens.total - yesterday.tokens.total,
    cacheWrite: today.tokens.cacheWrite - yesterday.tokens.cacheWrite,
  }

  const cacheSum = today.tokens.cacheRead + today.tokens.cacheWrite
  const cacheShare = cacheSum > 0 ? today.tokens.cacheRead / cacheSum : 0

  const notes = []
  if (!events.length) notes.push("Нет сообщений ассистента за последние 30 дней.")
  else if (!today.messages && !yesterday.messages) notes.push("За сегодня и вчера не было сообщений ассистента.")
  if (openrouter?.error) notes.push(`OpenRouter недоступен: ${openrouter.error}`)

  return {
    generatedAt: now,
    currency: "USD",
    today,
    yesterday,
    month,
    delta,
    trend,
    models,
    cache: {
      readToday: today.tokens.cacheRead,
      writeToday: today.tokens.cacheWrite,
      readYesterday: yesterday.tokens.cacheRead,
      writeYesterday: yesterday.tokens.cacheWrite,
      shareToday: cacheShare,
    },
    openrouter: {
      free: openrouter.free ?? [],
      bench: openrouter.bench ?? null,
      total: num(openrouter.total),
      source: "catalog",
      note:
        "Бенчмарки и цены — из OpenRouter /api/v1/models (AA Index, смешанная цена за 1M). Скорость в «Быстрые» — эвристика по имени: API не отдаёт t/s. Публичного дневного рейтинга у OpenRouter нет.",
    },
    balance,
    notes,
  }
}
