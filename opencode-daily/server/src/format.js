/** Text formatting shared by the terminal dialog and any plain-text surface. */

function num(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export function fmtMoney(v) {
  const n = num(v)
  const abs = Math.abs(n)
  if (abs === 0) return "$0.00"
  if (abs < 0.01) return `$${n.toFixed(4)}`
  return `$${n.toFixed(2)}`
}

export function fmtTok(v) {
  const n = num(v)
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`
  return String(Math.round(n))
}

function signedMoney(v) {
  const n = num(v)
  if (n === 0) return fmtMoney(0)
  return `${n > 0 ? "+" : "-"}${fmtMoney(Math.abs(n))}`
}

function pad(label, width) {
  return label.length >= width ? label : label + " ".repeat(width - label.length)
}

function dateRu(key) {
  const [y, m, d] = String(key || "").split("-")
  if (!y || !m || !d) return key || ""
  return `${d}.${m}.${y}`
}

export function formatCompact(s) {
  if (!s) return "Сегодня · нет данных"
  const t = s.today ?? {}
  const tokens = fmtTok(t.tokens?.total ?? 0)
  const cache = fmtTok(t.tokens?.cacheWrite ?? 0)
  return `Сегодня · ${fmtMoney(t.cost)} · ${tokens} ток · холодный кеш ${cache}`
}

export function formatFull(s) {
  if (!s) return "Нет данных."
  const t = s.today ?? {}
  const y = s.yesterday ?? {}
  const lines = []

  lines.push(`Сводка за ${dateRu(t.date)}`)
  lines.push("")
  lines.push(
    `${pad("Сегодня", 9)} ${fmtMoney(t.cost)} · ${fmtTok(t.tokens?.total)} ток · холодный кеш ${fmtTok(t.tokens?.cacheWrite)}`,
  )
  lines.push(
    `${pad("Вчера", 9)} ${fmtMoney(y.cost)} · ${fmtTok(y.tokens?.total)} ток · холодный кеш ${fmtTok(y.tokens?.cacheWrite)}`,
  )
  const dt = num(s.delta?.tokens)
  const dtLabel = `${dt >= 0 ? "+" : "-"}${fmtTok(Math.abs(dt))}`
  lines.push(`Разница   ${signedMoney(s.delta?.cost)} по деньгам, ${dtLabel} по токенам`)
  lines.push("")

  const readToday = fmtTok(s.cache?.readToday)
  const writeToday = fmtTok(s.cache?.writeToday)
  lines.push(`Кеш: чтение ${readToday}, запись (холодный кеш) ${writeToday}`)
  lines.push(`Сообщений ассистента: ${t.messages ?? 0}, сессий: ${t.sessions ?? 0}`)
  lines.push("")

  const models = Array.isArray(s.models) ? s.models.slice(0, 8) : []
  lines.push("Топ моделей сегодня (по вашим сессиям):")
  if (!models.length) {
    lines.push("  нет данных")
  } else {
    models.forEach((m, i) => {
      const label = `${m.providerID}/${m.modelID}`
      lines.push(`  ${i + 1}. ${label}  ${fmtMoney(m.costToday)}  ${fmtTok(m.tokensToday)} ток`)
    })
  }
  lines.push("")

  const free = Array.isArray(s.openrouter?.free) ? s.openrouter.free : []
  lines.push("Новые бесплатные модели OpenRouter:")
  if (!free.length) {
    lines.push("  нет данных")
  } else {
    free.slice(0, 6).forEach((m) => {
      lines.push(`  • ${m.name}  (${m.id})`)
    })
  }

  if (s.balance) {
    lines.push("")
    const limit = s.balance.limit == null ? "без лимита" : fmtMoney(s.balance.limit)
    lines.push(`Баланс OpenRouter: за день ${fmtMoney(s.balance.usageDaily)}, всего ${fmtMoney(s.balance.usage)}, лимит ${limit}`)
  }

  if (s.openrouter?.note) {
    lines.push("")
    lines.push(`Примечание: ${s.openrouter.note}`)
  }
  if (Array.isArray(s.notes)) {
    for (const n of s.notes) lines.push(`Примечание: ${n}`)
  }

  return lines.join("\n")
}
