/**
 * OpenRouter reads. The catalog and benchmark lists need no key; the balance
 * needs `OPENROUTER_API_KEY` and is best-effort. Everything here is defensive:
 * a network failure never breaks the summary, it just omits the section.
 *
 * Benchmark source: `benchmarks.artificial_analysis.intelligence_index`.
 * Price is the mixed rate (3:1 input/output) in USD per 1M tokens.
 */

const MODELS_URL = "https://openrouter.ai/api/v1/models"
const KEY_URL = "https://openrouter.ai/api/v1/auth/key"
const TIMEOUT = 8000

// OpenRouter does not expose tokens/second, so "fast" is a name heuristic on
// the flash/haiku/mini family that providers use for low-latency models.
const FAST_RE = /(flash|haiku|mini|lite|nano|fast|air|small|turbo|instant|lightning|scout)/i

function num(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

function isFreePricing(m) {
  const p = m?.pricing
  if (!p) return false
  return num(p.prompt) === 0 && num(p.completion) === 0
}

function hasTextOutput(m) {
  const a = m?.architecture ?? {}
  const om = a.output_modalities
  if (Array.isArray(om) && om.length) return om.includes("text")
  const mod = String(a.modality ?? "")
  if (!mod) return true
  return /->\s*text/.test(mod) || mod.endsWith("text")
}

function aaIndex(m) {
  const v = m?.benchmarks?.artificial_analysis?.intelligence_index
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function mixedPerM(m) {
  const p = m?.pricing ?? {}
  return ((3 * num(p.prompt) + num(p.completion)) / 4) * 1e6
}

function providerOf(m) {
  const name = String(m?.name ?? "")
  const i = name.indexOf(":")
  if (i > 0) return name.slice(0, i).trim()
  return String(m?.id ?? "").split("/")[0] || ""
}

function isBatch(m) {
  return String(m?.id ?? "").endsWith(":batch")
}

function pub(x) {
  // Free models carry no mixed price: keep every value JSON-safe.
  return {
    id: x.id,
    name: x.name,
    q: x.q ?? null,
    p: x.p ?? null,
    pin: x.pin ?? null,
    pout: x.pout ?? null,
    ctx: x.ctx ?? null,
    prov: x.prov ?? null,
  }
}

export async function fetchCatalog() {
  try {
    const res = await fetch(MODELS_URL, { signal: AbortSignal.timeout(TIMEOUT) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const body = await res.json()
    const models = Array.isArray(body?.data) ? body.data : []

    const paid = []
    const freeAll = []

    for (const m of models) {
      if (!m?.id) continue
      if (isBatch(m)) continue
      if (!hasTextOutput(m)) continue
      const q = aaIndex(m)
      const base = {
        id: m.id,
        name: m.name || m.id,
        ctx: num(m.context_length),
        prov: providerOf(m),
        q,
      }
      const perM = (v) => num(v) * 1e6
      const pin = perM(m?.pricing?.prompt)
      const pout = perM(m?.pricing?.completion)
      if (isFreePricing(m)) {
        freeAll.push({ ...base, created: num(m.created), pin: 0, pout: 0 })
      } else {
        const p = mixedPerM(m)
        if (p > 0) paid.push({ ...base, p, pin, pout })
      }
    }

    // Legacy list for the terminal: newest free models in the catalog.
    const free = freeAll
      .slice()
      .sort((a, b) => b.created - a.created)
      .slice(0, 8)
      .map((m) => ({ id: m.id, name: m.name, created: m.created, context: m.ctx, q: m.q }))

    const withQ = paid.filter((x) => x.q != null && x.q > 0)
    const freeQ = freeAll
      .filter((x) => x.q != null)
      .sort((a, b) => b.q - a.q || a.name.localeCompare(b.name))

    let bench = null
    if (withQ.length) {
      const minP = Math.min(...withQ.map((x) => x.p))
      const maxP = Math.max(...withQ.map((x) => x.p))
      const maxQ = Math.max(...withQ.map((x) => x.q))
      const pts = withQ.map((x) => [x.p, x.q])
      // «Лучший баланс»: сначала «умная половина» (AA не ниже медианы), внутри неё —
      // по возрастанию цены; потом остальные по AA на доллар. Так умные и дешёвые сверху.
      const median = (xs) => {
        const s = xs.slice().sort((a, b) => a - b)
        return s[Math.floor(s.length / 2)] ?? 0
      }
      const midQ = median(withQ.map((m) => m.q))
      const smart = withQ.filter((m) => m.q >= midQ).sort((a, b) => a.p - b.p || b.q - a.q)
      const inSmart = new Set(smart.map((m) => m.id))
      const rest = withQ
        .filter((m) => !inSmart.has(m.id))
        .sort((a, b) => b.q / b.p - a.q / a.p || b.q - a.q)
      const value = smart.concat(rest).slice(0, 50).map(pub)
      const fast = withQ
        .filter((x) => FAST_RE.test(x.name))
        .sort((a, b) => a.p - b.p || b.q - a.q)
        .slice(0, 50)
        .map(pub)
      const top = withQ
        .slice()
        .sort((a, b) => b.q - a.q || a.p - b.p)
        .slice(0, 50)
        .map(pub)
      const freeRanked = freeQ.slice(0, 50).map(pub)
      bench = {
        count: withQ.length,
        minP,
        maxP,
        maxQ,
        pts,
        value,
        fast,
        top,
        free: freeRanked,
      }
    }

    return { free, bench, total: models.length }
  } catch (err) {
    return { free: [], bench: null, total: 0, error: String(err?.message || err) }
  }
}

export async function fetchBalance(key = process.env.OPENROUTER_API_KEY) {
  if (!key) return null
  try {
    const res = await fetch(KEY_URL, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(TIMEOUT),
    })
    if (!res.ok) return null
    const body = await res.json()
    const d = body?.data
    if (!d) return null
    return {
      usage: num(d.usage),
      usageDaily: num(d.usage_daily),
      limit: d.limit == null ? null : num(d.limit),
      isFreeTier: Boolean(d.is_free_tier),
      freeDailyRequests: num(d.free_model_daily_requests),
    }
  } catch {
    return null
  }
}
