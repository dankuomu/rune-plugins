/**
 * Server-side collection: reads sessions and their assistant messages through
 * the plugin context, turns them into flat events, and combines them with
 * OpenRouter data through the pure `buildSummary`.
 */

import { buildSummary, dayKey, num, toMs } from "./summary.js"
import { fetchCatalog, fetchBalance } from "./openrouter.js"

const MEMO_MS = 60_000
let memo = null

function assistantMessage(m) {
  const kind = m?.type ?? m?.role
  return kind === "assistant"
}

function toEvent(m, session) {
  if (!assistantMessage(m)) return null
  const ts = toMs(m.time?.created ?? m.time?.completed ?? m.created)
  if (!ts) return null
  const t = m.tokens ?? {}
  const cache = t.cache ?? {}
  const loc = session?.location ?? {}
  return {
    ts,
    sessionID: sessionID(session),
    project: loc.directory ?? session?.directory ?? session?.location?.path ?? null,
    providerID: m.model?.providerID ?? m.providerID ?? "unknown",
    modelID: m.model?.id ?? m.modelID ?? "unknown",
    cost: num(m.cost),
    tokens: {
      input: num(t.input),
      output: num(t.output),
      reasoning: num(t.reasoning),
      cacheRead: num(cache.read ?? t.cacheRead),
      cacheWrite: num(cache.write ?? t.cacheWrite),
    },
  }
}

async function listSessions(ctx) {
  const out = []
  let cursor
  for (let page = 0; page < 40; page += 1) {
    const input = cursor ? { cursor, limit: 200 } : { limit: 200 }
    let res
    try {
      res = await ctx.session.list(input)
    } catch {
      break
    }
    const data = res?.data ?? res?.sessions ?? (Array.isArray(res) ? res : [])
    out.push(...data)
    const next = res?.cursor?.next
    if (!next) break
    cursor = next
  }
  return out
}

function sessionID(s) {
  return s?.id ?? s?.sessionID ?? s?.session?.id
}

function sessionUpdated(s) {
  const t = s?.time ?? {}
  return toMs(t.updated ?? t.created ?? t.idle) || 0
}

async function collectEvents(ctx) {
  // 30-day trend needs a full month of history; keep a one-day margin.
  const since = Date.now() - 31 * 24 * 3600 * 1000
  const sessions = await listSessions(ctx)
  const events = []
  for (const s of sessions) {
    const id = sessionID(s)
    if (!id) continue
    // Skip sessions that could not have messages in the window.
    const updated = sessionUpdated(s)
    if (updated && updated < since) continue
    let messages
    try {
      messages = await ctx.session.context({ sessionID: id })
    } catch {
      continue
    }
    const list = Array.isArray(messages) ? messages : (messages?.messages ?? [])
    for (const m of list) {
      const ev = toEvent(m, s)
      if (ev) events.push(ev)
    }
  }
  return events
}

export async function collectSummary(ctx, input = {}) {
  const now = Date.now()
  if (!input.refresh && memo && now - memo.at < MEMO_MS) {
    return { ...memo.value, cached: true }
  }

  const [events, catalog, balance] = await Promise.all([
    collectEvents(ctx),
    fetchCatalog(),
    fetchBalance(),
  ])

  const value = buildSummary(events, { now, openrouter: catalog, balance })
  value.cached = false
  value.todayKey = dayKey(now)
  memo = { at: now, value }
  return value
}

/** Test seam: clears the memo between runs. */
export function resetMemo() {
  memo = null
}
