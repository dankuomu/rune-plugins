import { Command, Panel, Plugin, Style } from "@opencode/plugin/gui"
import { createSignal, For, onCleanup, onMount, Show } from "solid-js"
import { daily } from "./rpc.js"
import { fmtMoney, fmtTok } from "./format.js"

type Summary = any

const PALETTE = ["#fab283", "#9dbefe", "#fcd53a", "#edb2f1", "#6bd586", "#9e99f7"]
const TOKEN_COLORS = {
  input: "#9dbefe",
  output: "#fab283",
  reasoning: "#9e99f7",
  cacheRead: "#8f8f8f",
  cacheWrite: "#fcd53a",
}

const styles = `
.odd-root{display:flex;flex-direction:column;height:100%;overflow:auto;font-size:var(--font-size-base,13px);font-family:var(--font-family-sans,inherit);color:var(--text-base,inherit);background:var(--background-base,transparent)}
.odd-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 14px;background:var(--background-base,transparent);backdrop-filter:blur(8px);border-bottom:1px solid var(--border-weaker-base,rgba(127,127,127,.18))}
.odd-title{font-weight:600;font-size:14px;color:var(--text-strong,inherit)}
.odd-sub{opacity:.6;font-size:11px;margin-top:2px;font-family:var(--font-family-mono,inherit)}
.odd-body{padding:14px;display:flex;flex-direction:column;gap:16px}
.odd-section{display:flex;flex-direction:column;gap:8px}
.odd-section-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.odd-section-title{font-size:10.5px;font-weight:650;text-transform:uppercase;letter-spacing:.06em;color:var(--text-base,inherit);opacity:.8}
.odd-section-note{font-size:10px;opacity:.55;font-family:var(--font-family-mono,inherit);white-space:nowrap}
.odd-cards{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.odd-kpi{border:1px solid var(--border-weaker-base,rgba(127,127,127,.22));border-radius:12px;padding:11px 12px;background:var(--surface-raised-stronger-non-alpha,var(--surface-raised-base,rgba(127,127,127,.06)));min-width:0}
.odd-kpi.accent{box-shadow:inset 3px 0 0 var(--surface-brand-base,#fab283)}
.odd-kpi-label{font-size:10px;text-transform:uppercase;letter-spacing:.06em;opacity:.6}
.odd-kpi-money{font-size:24px;font-weight:650;margin:3px 0 1px;font-variant-numeric:tabular-nums;color:var(--text-strong,inherit);letter-spacing:-.01em}
.odd-kpi-delta{font-size:10.5px;font-family:var(--font-family-mono,inherit);font-variant-numeric:tabular-nums;margin-bottom:8px}
.odd-kpi-delta.up{color:#f87171}
.odd-kpi-delta.down{color:#34d399}
.odd-kpi-delta span{opacity:.55}
.odd-kpi-mini{display:flex;flex-direction:column;gap:5px;margin-top:6px}
.odd-mini{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:11px}
.odd-mini-label{opacity:.6;white-space:nowrap}
.odd-mini-value{font-family:var(--font-family-mono,inherit);font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.odd-mini-value small{opacity:.55;font-size:9.5px}
.odd-charts{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.odd-chart-cell{display:flex;flex-direction:column;gap:8px;min-width:0}
.odd-chart-cell .odd-section-head{flex-direction:column;align-items:flex-start;gap:1px}
.odd-chart-cell .odd-section-title{font-size:10px}
.odd-chart-figure{display:flex;justify-content:center;padding:2px 0}
.odd-donut{position:relative;width:118px;height:118px;flex:none}
.odd-donut svg{display:block;width:118px;height:118px;overflow:visible}
.odd-donut-center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;pointer-events:none}
.odd-dc-val{font-family:var(--font-family-mono,inherit);font-size:15px;font-weight:650;font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.odd-dc-cap{font-size:8.5px;opacity:.55;text-transform:uppercase;letter-spacing:.05em}
.odd-donut-seg,.odd-pie-seg{transition:opacity .14s ease}
.odd-donut-seg:hover,.odd-pie-seg:hover{opacity:.82}
.odd-legend{display:flex;flex-direction:column;gap:6px;min-width:0}
.odd-legend-row{display:grid;grid-template-columns:8px 1fr auto;gap:6px;align-items:center;font-size:11px;min-width:0}
.odd-legend-dot{width:8px;height:8px;border-radius:2px;background:var(--c)}
.odd-legend-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.odd-legend-name small{display:block;font-size:9.5px;opacity:.5;margin-top:-1px}
.odd-legend-val{font-family:var(--font-family-mono,inherit);font-size:10.5px;font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.odd-legend-val small{opacity:.55;font-size:9.5px}
.odd-stack{display:flex;height:16px;border-radius:5px;overflow:hidden;background:var(--surface-base,rgba(127,127,127,.12));border:1px solid var(--border-weaker-base,rgba(127,127,127,.2))}
.odd-stack>span{height:100%;transition:opacity .14s ease}
.odd-stack>span:hover{opacity:.8}
.odd-token-legend{display:grid;grid-template-columns:1fr 1fr;gap:5px 12px}
.odd-token-item{display:grid;grid-template-columns:8px 1fr auto;gap:6px;align-items:center;font-size:11px;font-variant-numeric:tabular-nums}
.odd-token-item i{width:8px;height:8px;border-radius:2px;background:var(--c);display:block}
.odd-token-item .l{opacity:.7}
.odd-token-item .v{font-family:var(--font-family-mono,inherit);font-size:10.5px}
.odd-cache-top{display:flex;align-items:center;justify-content:space-between;gap:10px}
.odd-cache-pct{font-family:var(--font-family-mono,inherit);font-size:22px;font-weight:650;color:var(--surface-brand-base,#fab283);font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.odd-cache-pct small{font-size:11px;opacity:.55;font-weight:400}
.odd-cache-bar{display:flex;height:10px;border-radius:5px;overflow:hidden;background:var(--surface-base,rgba(127,127,127,.12));border:1px solid var(--border-weaker-base,rgba(127,127,127,.2))}
.odd-cache-bar>span{height:100%}
.odd-cache-rows{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.odd-cache-cell{display:flex;flex-direction:column;gap:2px;min-width:0}
.odd-cache-cell .l{font-size:10px;opacity:.6;display:flex;align-items:center;gap:6px}
.odd-cache-cell .l i{width:7px;height:7px;border-radius:2px;display:block;flex:none}
.odd-cache-cell .v{font-family:var(--font-family-mono,inherit);font-size:14px;font-weight:600;font-variant-numeric:tabular-nums}
.odd-cache-cell .s{font-size:9.5px;opacity:.55;font-family:var(--font-family-mono,inherit)}
.odd-toggle{display:inline-flex;background:var(--surface-base,rgba(127,127,127,.1));border:1px solid var(--border-weaker-base,rgba(127,127,127,.2));border-radius:7px;padding:2px;gap:1px}
.odd-toggle button{font-size:11px;font-family:var(--font-family-mono,inherit);color:var(--text-base,inherit);opacity:.55;padding:3px 9px;border-radius:5px;background:transparent;border:0;cursor:pointer}
.odd-toggle button.on{background:var(--surface-raised-stronger-non-alpha,var(--surface-raised-base,rgba(127,127,127,.16)));color:var(--text-strong,inherit);opacity:1}
.odd-trend{width:100%;height:auto;display:block;margin-top:2px}
.odd-grid-line{stroke:rgba(127,127,127,.18);stroke-width:1}
.odd-axis-text{fill:var(--text-base,inherit);opacity:.55;font-size:8.5px;font-family:var(--font-family-mono,monospace)}
.odd-trend .area{fill:rgba(250,178,131,.12)}
.odd-trend .line{fill:none;stroke:var(--surface-brand-base,#fab283);stroke-width:1.8;stroke-linejoin:round;stroke-linecap:round}
.odd-trend .pt{fill:var(--background-base,#111);stroke:var(--surface-brand-base,#fab283);stroke-width:1.6}
.odd-trend .pt-active{fill:var(--surface-brand-base,#fab283);stroke:var(--background-base,#111);stroke-width:2.2}
.odd-bench{display:flex;flex-direction:column;gap:8px}
.odd-bench-svg{width:100%;height:auto;display:block;margin-top:2px}
.odd-bench .dot{fill:rgba(164,170,179,.32)}
.odd-bench .front-line{fill:none;stroke:var(--surface-brand-base,#fab283);stroke-width:1.5;stroke-linejoin:round;stroke-linecap:round;opacity:.9}
.odd-bench .front-dot{fill:var(--surface-brand-base,#fab283)}
.odd-bench .hot{fill:var(--surface-brand-base,#fab283);stroke:var(--background-base,#111);stroke-width:2}
.odd-bench .lbl{fill:var(--text-base,inherit);opacity:.75;font-size:8.5px;font-family:var(--font-family-mono,monospace)}
.odd-bench .lbl-strong{fill:var(--text-strong,inherit);font-size:8.5px;font-family:var(--font-family-mono,monospace);font-weight:600}
.odd-bench-legend{display:flex;gap:12px;flex-wrap:wrap;font-size:10px;opacity:.6;font-family:var(--font-family-mono,inherit)}
.odd-bench-legend i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:5px;vertical-align:middle;background:var(--surface-brand-base,#fab283)}
.odd-bench-legend i.grey{background:rgba(164,170,179,.55)}
.odd-cols{display:grid;grid-template-columns:1fr 1fr;gap:14px 16px;align-items:start}
.odd-bcol{display:flex;flex-direction:column;min-width:0}
.odd-bcol-head{min-height:26px;display:flex;flex-direction:column;gap:1px;margin-bottom:4px}
.odd-bcol-title{font-size:10px;font-weight:650;letter-spacing:.04em;text-transform:uppercase;color:var(--text-base,inherit);opacity:.85;line-height:1.3}
.odd-bcol-note{font-size:9px;opacity:.5;font-family:var(--font-family-mono,inherit)}
.odd-col-list{display:flex;flex-direction:column}
.odd-col-row{display:flex;flex-direction:column;gap:2px;min-width:0;padding:7px 0;border-top:1px solid var(--border-weaker-base,rgba(127,127,127,.14))}
.odd-col-row:first-child{border-top:0;padding-top:0}
.odd-col-top{display:flex;align-items:center;gap:6px;min-width:0}
.odd-col-rank{flex:none;width:12px;text-align:right;font-family:var(--font-family-mono,inherit);font-size:9px;opacity:.45;font-variant-numeric:tabular-nums}
.odd-col-name{flex:1;min-width:0;font-size:11px;line-height:1.25;color:var(--text-base,inherit);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.odd-col-row.top .odd-col-name{color:var(--text-strong,inherit)}
.odd-col-sub{display:flex;align-items:baseline;justify-content:space-between;gap:6px;padding-left:18px}
.odd-col-meta{min-width:0;font-family:var(--font-family-mono,inherit);font-size:9px;opacity:.55;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.odd-col-score{flex:none;font-family:var(--font-family-mono,inherit);font-size:11px;font-weight:600;opacity:.8;font-variant-numeric:tabular-nums;line-height:1}
.odd-col-score small{margin-left:1px;font-size:8px;font-weight:400;opacity:.6}
.odd-col-row.top .odd-col-score{color:var(--surface-brand-base,#fab283);opacity:1}
.odd-pager{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:6px;padding-top:6px;border-top:1px solid var(--border-weaker-base,rgba(127,127,127,.18))}
.odd-pager button{appearance:none;background:var(--surface-base,rgba(127,127,127,.1));border:1px solid var(--border-weaker-base,rgba(127,127,127,.2));color:inherit;width:24px;height:20px;border-radius:6px;font-family:var(--font-family-mono,inherit);font-size:12px;line-height:1;display:grid;place-items:center;cursor:pointer}
.odd-pager button:disabled{opacity:.3;cursor:default}
.odd-pager .count{font-family:var(--font-family-mono,inherit);font-size:10px;opacity:.55;font-variant-numeric:tabular-nums}
.odd-balance{display:flex;flex-direction:column;gap:8px}
.odd-balance-row{display:flex;align-items:center;justify-content:space-between;font-size:12px;opacity:.8}
.odd-balance-row b{font-family:var(--font-family-mono,inherit);font-variant-numeric:tabular-nums;color:var(--text-strong,inherit);font-weight:600}
.odd-balance-track{height:6px;border-radius:3px;background:var(--surface-base,rgba(127,127,127,.12));border:1px solid var(--border-weaker-base,rgba(127,127,127,.2));overflow:hidden}
.odd-balance-track>span{display:block;height:100%;background:#9dbefe;border-radius:3px}
.odd-balance-cap{font-size:10px;opacity:.55;font-family:var(--font-family-mono,inherit);display:flex;justify-content:space-between}
.odd-empty{font-size:11px;opacity:.5}
.odd-note{font-size:10.5px;opacity:.5;line-height:1.5;border-top:1px dashed var(--border-weaker-base,rgba(127,127,127,.22));padding-top:8px}
.odd-error{font-size:12px;color:#ef4444;padding:0 14px 8px}
.odd-loading{padding:10px 14px;opacity:.6;font-size:12px}
@media (max-width:520px){.odd-charts{grid-template-columns:1fr}.odd-cards{grid-template-columns:1fr}.odd-cols{grid-template-columns:1fr}}
`

function fmtPrice(n: number) {
  const v = Number(n) || 0
  if (v === 0) return "0"
  if (v < 0.01) return v.toFixed(4)
  if (v < 1) return String(parseFloat(v.toFixed(3)))
  return v.toFixed(v % 1 === 0 ? 0 : 2)
}

function fmtTokShort(n: number) {
  const v = Number(n) || 0
  if (v >= 1e9) return `${(v / 1e9).toFixed(1)}B`
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`
  return String(Math.round(v))
}

function pct(part: number, whole: number) {
  return whole ? Math.round((part / whole) * 1000) / 10 : 0
}

function plural(n: number, one: string, few: string, many: string) {
  const a = Math.abs(n) % 100
  const b = n % 10
  if (a > 10 && a < 20) return many
  if (b > 1 && b < 5) return few
  if (b === 1) return one
  return many
}

function stripProvider(name: string) {
  return String(name || "")
    .replace(/^[^:]+:\s*/, "")
    .replace(/\s*\(free\)\s*$/i, "")
}

function weekday(key: string) {
  const [y, m, d] = String(key).split("-").map(Number)
  return ["вс", "пн", "вт", "ср", "чт", "пт", "сб"][new Date(y, m - 1, d).getDay()]
}

function dayMonth(key: string) {
  const [, m, d] = String(key).split("-").map(Number)
  return `${d}.${m}`
}

function arcPath(cx: number, cy: number, rOut: number, rIn: number, a0: number, a1: number) {
  const p = (r: number, a: number) => [cx + r * Math.sin(a), cy - r * Math.cos(a)]
  const [x0, y0] = p(rOut, a0)
  const [x1, y1] = p(rOut, a1)
  const [x2, y2] = p(rIn, a1)
  const [x3, y3] = p(rIn, a0)
  const large = a1 - a0 > Math.PI ? 1 : 0
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${rOut} ${rOut} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} L${x2.toFixed(2)} ${y2.toFixed(2)} A${rIn} ${rIn} 0 ${large} 0 ${x3.toFixed(2)} ${y3.toFixed(2)} Z`
}

function pieSlice(cx: number, cy: number, r: number, a0: number, a1: number) {
  const p = (rr: number, a: number) => [cx + rr * Math.sin(a), cy - rr * Math.cos(a)]
  const [x0, y0] = p(r, a0)
  const [x1, y1] = p(r, a1)
  const large = a1 - a0 > Math.PI ? 1 : 0
  return `M${cx.toFixed(2)} ${cy.toFixed(2)} L${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`
}

function DayCard(props: { label: string; day: any; accent?: boolean; other?: any; otherLabel?: string }) {
  const day = () => props.day ?? {}
  const tokens = () => day().tokens ?? {}
  const diff = () => (props.other ? day().cost - (props.other?.cost ?? 0) : 0)
  const dpct = () => (props.other?.cost ? Math.round((diff() / props.other.cost) * 1000) / 10 : 0)
  const up = () => diff() >= 0
  return (
    <div classList={{ "odd-kpi": true, accent: !!props.accent }}>
      <div class="odd-kpi-label">{props.label}</div>
      <div class="odd-kpi-money">{fmtMoney(day().cost)}</div>
      <Show when={props.other}>
        <div classList={{ "odd-kpi-delta": true, up: up(), down: !up() }}>
          {up() ? "▲ " : "▼ "}
          {fmtMoney(Math.abs(diff()))} <span>{dpct() > 0 ? "+" : ""}{dpct()}% {props.otherLabel ?? ""}</span>
        </div>
      </Show>
      <div class="odd-kpi-mini">
        <div class="odd-mini">
          <span class="odd-mini-label">Токены</span>
          <span class="odd-mini-value">{fmtTokShort(tokens().total)}</span>
        </div>
        <div class="odd-mini">
          <span class="odd-mini-label">Холодный кеш</span>
          <span class="odd-mini-value">{fmtTokShort(tokens().cacheWrite)}</span>
        </div>
        <div class="odd-mini">
          <span class="odd-mini-label">Активность</span>
          <span class="odd-mini-value">{day().messages ?? 0}<small> · {day().sessions ?? 0} сес.</small></span>
        </div>
      </div>
    </div>
  )
}

function Donut(props: { models: any[] }) {
  const total = () => props.models.reduce((s, m) => s + m.cost, 0) || 1
  const segs = () => {
    const list = props.models ?? []
    const twoPi = Math.PI * 2
    const pad = 0.04
    let cursor = 0
    return list.map((m, i) => {
      const span = (m.cost / total()) * twoPi
      const a0 = cursor + Math.min(pad, span * 0.4) / 2
      const a1 = cursor + span - Math.min(pad, span * 0.4) / 2
      cursor += span
      return { d: arcPath(64, 64, 60, 40, a0, a1), color: PALETTE[i % PALETTE.length], m }
    })
  }
  return (
    <div class="odd-chart-cell">
      <div class="odd-section-head">
        <span class="odd-section-title">Расход по моделям</span>
        <span class="odd-section-note">{props.models.length} {plural(props.models.length, "модель", "модели", "моделей")}</span>
      </div>
      <Show when={props.models.length > 0} fallback={<div class="odd-empty">Нет расходов за день.</div>}>
        <div class="odd-chart-figure">
          <div class="odd-donut">
            <svg viewBox="0 0 128 128" role="img" aria-label="Расход по моделям">
              <For each={segs()}>
                {(s) => (
                  <path class="odd-donut-seg" d={s.d} fill={s.color}>
                    <title>{`${s.m.name} · ${s.m.provider}: ${fmtMoney(s.m.cost)} · ${pct(s.m.cost, total())}%`}</title>
                  </path>
                )}
              </For>
            </svg>
            <div class="odd-donut-center">
              <span class="odd-dc-val">{fmtMoney(total())}</span>
              <span class="odd-dc-cap">за день</span>
            </div>
          </div>
        </div>
        <div class="odd-legend">
          <For each={props.models}>
            {(m, i) => (
              <div class="odd-legend-row">
                <span class="odd-legend-dot" style={`--c:${PALETTE[i() % PALETTE.length]}`} />
                <span class="odd-legend-name">{m.name}<small>{m.provider}</small></span>
                <span class="odd-legend-val">{fmtMoney(m.cost)}<small> · {pct(m.cost, total())}%</small></span>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  )
}

function Projects(props: { projects: any[] }) {
  const total = () => props.projects.reduce((s, p) => s + p.cost, 0) || 1
  const segs = () => {
    const list = props.projects ?? []
    const twoPi = Math.PI * 2
    const pad = 0.03
    let cursor = 0
    return list.map((p, i) => {
      const span = (p.cost / total()) * twoPi
      const a0 = cursor + Math.min(pad, span * 0.4) / 2
      const a1 = cursor + span - Math.min(pad, span * 0.4) / 2
      cursor += span
      return { d: pieSlice(64, 64, 60, a0, a1), color: PALETTE[i % PALETTE.length], p }
    })
  }
  return (
    <div class="odd-chart-cell">
      <div class="odd-section-head">
        <span class="odd-section-title">Расход по проектам</span>
        <span class="odd-section-note">{props.projects.length} {plural(props.projects.length, "проект", "проекта", "проектов")}</span>
      </div>
      <Show when={props.projects.length > 0} fallback={<div class="odd-empty">Нет данных по проектам.</div>}>
        <div class="odd-chart-figure">
          <div class="odd-donut">
            <svg viewBox="0 0 128 128" role="img" aria-label="Расход по проектам">
              <For each={segs()}>
                {(s) => (
                  <path class="odd-pie-seg" d={s.d} fill={s.color}>
                    <title>{`${s.p.name}: ${fmtMoney(s.p.cost)} · ${pct(s.p.cost, total())}% · ${s.p.sessions} сес.`}</title>
                  </path>
                )}
              </For>
            </svg>
          </div>
        </div>
        <div class="odd-legend">
          <For each={props.projects}>
            {(p, i) => (
              <div class="odd-legend-row">
                <span class="odd-legend-dot" style={`--c:${PALETTE[i() % PALETTE.length]}`} />
                <span class="odd-legend-name">{p.name}<small>{p.sessions} {plural(p.sessions, "сессия", "сессии", "сессий")}</small></span>
                <span class="odd-legend-val">{fmtMoney(p.cost)}<small> · {pct(p.cost, total())}%</small></span>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  )
}

function TokenBar(props: { tokens: any }) {
  const parts = () => {
    const t = props.tokens ?? {}
    return [
      { key: "input", label: "вход", full: "Вход", val: t.input ?? 0, color: TOKEN_COLORS.input },
      { key: "output", label: "выход", full: "Выход", val: t.output ?? 0, color: TOKEN_COLORS.output },
      { key: "reasoning", label: "рассужд.", full: "Рассуждения", val: t.reasoning ?? 0, color: TOKEN_COLORS.reasoning },
      { key: "cacheRead", label: "кеш чтение", full: "Чтение кеша", val: t.cacheRead ?? 0, color: TOKEN_COLORS.cacheRead },
      { key: "cacheWrite", label: "кеш запись", full: "Запись кеша", val: t.cacheWrite ?? 0, color: TOKEN_COLORS.cacheWrite },
    ]
  }
  const sum = () => parts().reduce((s, p) => s + p.val, 0) || 1
  return (
    <div class="odd-section">
      <div class="odd-section-head">
        <span class="odd-section-title">Состав токенов</span>
        <span class="odd-section-note">{fmtTokShort(sum())} с кешем</span>
      </div>
      <div class="odd-stack" role="img" aria-label="Состав токенов">
        <For each={parts()}>
          {(p) => <span style={`width:${(p.val / sum()) * 100}%;background:${p.color}`} title={`${p.full}: ${fmtTok(p.val)}`} />}
        </For>
      </div>
      <div class="odd-token-legend">
        <For each={parts()}>
          {(p) => (
            <div class="odd-token-item">
              <i style={`--c:${p.color}`} />
              <span class="l">{p.label}</span>
              <span class="v">{fmtTok(p.val)}</span>
            </div>
          )}
        </For>
      </div>
    </div>
  )
}

function Cache(props: { tokens: any }) {
  const read = () => props.tokens?.cacheRead ?? 0
  const write = () => props.tokens?.cacheWrite ?? 0
  const sum = () => read() + write()
  const share = () => (sum() ? read() / sum() : 0)
  const sharePct = () => Math.round(share() * 1000) / 10
  return (
    <div class="odd-section">
      <div class="odd-cache-top">
        <span class="odd-section-title">Холодный кеш</span>
        <span class="odd-cache-pct">{sharePct()}%<small> из кеша</small></span>
      </div>
      <div class="odd-cache-bar" aria-hidden="true">
        <span style={`width:${share() * 100}%;background:var(--surface-brand-base,#fab283)`} />
        <span style={`width:${(1 - share()) * 100}%;background:#fcd53a`} />
      </div>
      <div class="odd-cache-rows">
        <div class="odd-cache-cell">
          <span class="l"><i style="background:var(--surface-brand-base,#fab283)" />чтение из кеша</span>
          <span class="v">{fmtTokShort(read())}</span>
          <span class="s">{pct(read(), sum())}% кеша</span>
        </div>
        <div class="odd-cache-cell">
          <span class="l"><i style="background:#fcd53a" />запись в кеш</span>
          <span class="v">{fmtTokShort(write())}</span>
          <span class="s">{pct(write(), sum())}% кеша</span>
        </div>
      </div>
    </div>
  )
}

function Trend(props: { trend: any[] }) {
  const [range, setRange] = createSignal<7 | 30>(7)
  const series = () => {
    const arr = props.trend ?? []
    return arr.slice(-(range() === 7 ? 7 : 30))
  }
  const geom = () => {
    const s = series()
    const W = 360
    const H = 122
    const padL = 30
    const padR = 8
    const padT = 12
    const padB = 22
    const plotW = W - padL - padR
    const plotH = H - padT - padB
    const n = s.length
    const maxV = (Math.max(0, ...s.map((d) => d.cost)) || 1) * 1.15
    const X = (i: number) => padL + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW)
    const Y = (v: number) => padT + plotH - (v / maxV) * plotH
    const pts = s.map((d, i) => ({ x: X(i), y: Y(d.cost), v: d.cost, date: d.date, i }))
    const baseY = Y(0)
    const lineD = pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ")
    const areaD = pts.length
      ? `M${pts[0].x.toFixed(2)} ${baseY.toFixed(2)} ${pts.map((p) => `L${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ")} L${pts[pts.length - 1].x.toFixed(2)} ${baseY.toFixed(2)} Z`
      : ""
    const grid = [maxV / 1.15, (maxV / 1.15) * 0.66, (maxV / 1.15) * 0.33].filter((v) => v > 0)
    return { W, H, padL, padR, padT, padB, plitW: plotW, plotH, pts, baseY, lineD, areaD, grid, n }
  }
  const activeIdx = () => geom().n - 1
  const showPoint = (i: number) => range() === 7 || i === activeIdx() || i % 5 === 0
  const showLabel = (i: number) => range() === 7 || i === 0 || i === geom().n - 1 || i % 5 === 0
  return (
    <div class="odd-section">
      <div class="odd-section-head">
        <span class="odd-section-title">Тренд расходов</span>
        <div class="odd-toggle" role="group" aria-label="Диапазон тренда">
          <button type="button" classList={{ on: range() === 7 }} onClick={() => setRange(7)}>7д</button>
          <button type="button" classList={{ on: range() === 30 }} onClick={() => setRange(30)}>30д</button>
        </div>
      </div>
      <Show when={(props.trend ?? []).length > 0} fallback={<div class="odd-empty">Нет истории.</div>}>
        <svg class="odd-trend" viewBox="0 0 360 122" role="img" aria-label="График расходов по дням">
          <For each={geom().grid}>
            {(gv) => (
              <g>
                <line class="odd-grid-line" x1={geom().padL} y1={geom().pts.length ? geom().pts[0].y * 0 + geom().padT + (geom().H - geom().padT - geom().padB) - (gv / ((Math.max(0, ...geom().pts.map((p) => p.v)) || 1) * 1.15)) * (geom().H - geom().padT - geom().padB) : geom().padT} x2={geom().W - geom().padR} y2={geom().pts.length ? geom().padT + (geom().H - geom().padT - geom().padB) - (gv / ((Math.max(0, ...geom().pts.map((p) => p.v)) || 1) * 1.15)) * (geom().H - geom().padT - geom().padB) : geom().padT} />
                <text class="odd-axis-text" x={2} y={geom().pts.length ? geom().padT + (geom().H - geom().padT - geom().padB) - (gv / ((Math.max(0, ...geom().pts.map((p) => p.v)) || 1) * 1.15)) * (geom().H - geom().padT - geom().padB) + 3 : geom().padT}>{`$${gv.toFixed(0)}`}</text>
              </g>
            )}
          </For>
          <line class="odd-grid-line" x1={geom().padL} y1={geom().baseY} x2={geom().W - geom().padR} y2={geom().baseY} />
          <path class="area" d={geom().areaD} />
          <path class="line" d={geom().lineD} />
          <For each={geom().pts}>
            {(p) => (
              <g>
                <Show when={showPoint(p.i)}>
                  <circle class={p.i === activeIdx() ? "pt pt-active" : "pt"} cx={p.x.toFixed(2)} cy={p.y.toFixed(2)} r={p.i === activeIdx() ? 4 : 2.4} />
                </Show>
                <circle class="odd-hit" cx={p.x.toFixed(2)} cy={p.y.toFixed(2)} r={9} fill="transparent">
                  <title>{`${p.i === activeIdx() ? "сегодня" : p.date}: ${fmtMoney(p.v)}`}</title>
                </circle>
              </g>
            )}
          </For>
          <For each={geom().pts}>
            {(p) => (
              <Show when={showLabel(p.i)}>
                <text class="odd-axis-text" x={p.x.toFixed(2)} y={geom().H - 6} text-anchor="middle">{range() === 7 ? weekday(p.date) : dayMonth(p.date)}</text>
              </Show>
            )}
          </For>
        </svg>
      </Show>
    </div>
  )
}

function Scatter(props: { bench: any }) {
  const view = () => {
    const b = props.bench
    if (!b || !b.pts || !b.pts.length) return null
    const W = 360
    const H = 196
    const padL = 30
    const padR = 14
    const padT = 14
    const padB = 26
    const plotW = W - padL - padR
    const plotH = H - padT - padB
    const minP = Math.max(b.minP || 0.01, 1e-6)
    const maxP = Math.max(b.maxP || minP * 10, minP * 1.0001)
    const lp0 = Math.log10(minP)
    const lp1 = Math.log10(maxP)
    const X = (p: number) => padL + ((Math.log10(Math.max(p, minP)) - lp0) / (lp1 - lp0 || 1)) * plotW
    const Y = (q: number) => padT + plotH - (q / (b.maxQ || 1)) * plotH
    const pts = b.pts.map(([p, q]: number[]) => ({ x: X(p), y: Y(q) }))
    const sorted = b.pts.slice().sort((a: number[], c: number[]) => a[0] - c[0])
    const front: { x: number; y: number }[] = []
    let mq = -1
    for (const [p, q] of sorted) {
      if (q > mq) {
        front.push({ x: X(p), y: Y(q) })
        mq = q
      }
    }
    const frontD = front.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ")
    const maxQ = b.maxQ || 60
    const yTicks = [0, Math.round(maxQ / 3), Math.round((maxQ * 2) / 3), Math.round(maxQ)]
    const xTicks = [0.02, 0.1, 1, 10].filter((p) => p >= minP * 0.999 && p <= maxP * 1.001)
    const hl: any[] = []
    const seen = new Set<string>()
    const push = (m: any, anchor: string, dy: number, strong: boolean) => {
      if (!m || seen.has(m.name)) return
      seen.add(m.name)
      hl.push({ x: X(m.p), y: Y(m.q), name: stripProvider(m.name), q: m.q, p: m.p, anchor, dy, strong })
    }
    push(b.fast?.[0], "start", 14, false)
    push(b.value?.[0], "start", -9, true)
    push(b.top?.[0], "end", -9, false)
    return { W, H, padL, padR, padT, padB, X, Y, pts, front, frontD, yTicks, xTicks, hl }
  }
  return (
    <div class="odd-section">
      <div class="odd-section-head">
        <span class="odd-section-title">Цена / качество</span>
        <span class="odd-section-note">{props.bench ? `AA Index · ${props.bench.count} моделей` : "нет данных"}</span>
      </div>
      <Show when={view()} fallback={<div class="odd-empty">Каталог бенчмарков недоступен.</div>}>
        {(v) => (
          <div class="odd-bench">
            <svg class="odd-bench-svg" viewBox={`0 0 ${v().W} ${v().H}`} role="img" aria-label="Цена против индекса интеллекта">
              <For each={v().yTicks}>
                {(q) => (
                  <g>
                    <line class="odd-grid-line" x1={v().padL} y1={v().Y(q)} x2={v().W - v().padR} y2={v().Y(q)} />
                    <text class="odd-axis-text" x={4} y={v().Y(q) + 3}>{q}</text>
                  </g>
                )}
              </For>
              <For each={v().xTicks}>
                {(p) => (
                  <g>
                    <line class="odd-grid-line" x1={v().X(p)} y1={v().padT} x2={v().X(p)} y2={v().padT + v().H - v().padT - v().padB} />
                    <text class="odd-axis-text" x={v().X(p)} y={v().H - 10} text-anchor="middle">{`$${fmtPrice(p)}`}</text>
                  </g>
                )}
              </For>
              <text class="odd-axis-text" x={4} y={v().padT - 4}>AA</text>
              <text class="odd-axis-text" x={v().W - v().padR} y={v().H - 10} text-anchor="end">$/1M</text>
              <For each={v().pts}>
                {(p) => <circle class="dot" cx={p.x.toFixed(1)} cy={p.y.toFixed(1)} r={2} />}
              </For>
              <path class="front-line" d={v().frontD} />
              <For each={v().front}>
                {(p) => <circle class="front-dot" cx={p.x.toFixed(1)} cy={p.y.toFixed(1)} r={2.6} />}
              </For>
              <For each={v().hl}>
                {(h) => (
                  <g>
                    <circle cx={h.x.toFixed(1)} cy={h.y.toFixed(1)} r={4.6} fill="none" stroke="var(--surface-brand-base,#fab283)" stroke-width={1.3} opacity={0.85} />
                    <circle class="hot" cx={h.x.toFixed(1)} cy={h.y.toFixed(1)} r={2.6}>
                      <title>{`${h.name}: AA ${h.q}, $${fmtPrice(h.p)} за 1M`}</title>
                    </circle>
                    <text class={h.strong ? "lbl-strong" : "lbl"} x={(h.anchor === "end" ? h.x - 7 : h.x + 7).toFixed(1)} y={(h.y + h.dy).toFixed(1)} text-anchor={h.anchor}>{h.name}</text>
                  </g>
                )}
              </For>
            </svg>
            <div class="odd-bench-legend">
              <span><i />Парето-фронт</span>
              <span><i class="grey" />все модели</span>
              <span>дешевле ← → дороже</span>
            </div>
          </div>
        )}
      </Show>
    </div>
  )
}

function Column(props: {
  title: string
  note: string
  items: any[]
  nameOf: (m: any) => string
  metaOf: (m: any) => string
  scoreOf: (m: any) => string
}) {
  const size = 5
  const [page, setPage] = createSignal(0)
  const pages = () => Math.max(1, Math.ceil((props.items?.length ?? 0) / size))
  const cur = () => Math.min(page(), pages() - 1)
  const slice = () => (props.items ?? []).slice(cur() * size, cur() * size + size)
  const go = (d: number) => {
    const np = cur() + d
    if (np < 0 || np >= pages()) return
    setPage(np)
  }
  return (
    <div class="odd-bcol">
      <div class="odd-bcol-head">
        <span class="odd-bcol-title">{props.title}</span>
        <span class="odd-bcol-note">{props.note}</span>
      </div>
      <Show when={(props.items?.length ?? 0) > 0} fallback={<div class="odd-empty">нет данных</div>}>
        <div class="odd-col-list">
          <For each={slice()}>
            {(m, i) => (
              <div classList={{ "odd-col-row": true, top: cur() * size + i() < 3 }}>
                <div class="odd-col-top">
                  <span class="odd-col-rank">{cur() * size + i() + 1}</span>
                  <span class="odd-col-name" title={props.nameOf(m)}>{props.nameOf(m)}</span>
                </div>
                <div class="odd-col-sub">
                  <span class="odd-col-meta">{props.metaOf(m)}</span>
                  <span class="odd-col-score">{props.scoreOf(m)}<small>AA</small></span>
                </div>
              </div>
            )}
          </For>
        </div>
        <Show when={pages() > 1}>
          <div class="odd-pager">
            <button type="button" disabled={cur() === 0} onClick={() => go(-1)} aria-label="Предыдущая страница">‹</button>
            <span class="count">{cur() + 1} / {pages()}</span>
            <button type="button" disabled={cur() >= pages() - 1} onClick={() => go(1)} aria-label="Следующая страница">›</button>
          </div>
        </Show>
      </Show>
    </div>
  )
}

function BenchColumns(props: { bench: any }) {
  const b = () => props.bench ?? {}
  return (
    <div class="odd-section">
      <div class="odd-cols">
        <Column
          title="Лучший баланс"
          note="индекс за $"
          items={b().value ?? []}
          nameOf={(m) => stripProvider(m.name)}
          metaOf={(m) => `$${fmtPrice(m.p)} / 1M`}
          scoreOf={(m) => String(m.q)}
        />
        <Column
          title="Бесплатные"
          note="по AA Index"
          items={b().free ?? []}
          nameOf={(m) => stripProvider(m.name)}
          metaOf={(m) => `${m.prov}${m.ctx ? ` · ${fmtTok(m.ctx)}` : ""}`}
          scoreOf={(m) => String(m.q)}
        />
        <Column
          title="Быстрые · дешёвые"
          note="AA · цена · ctx"
          items={b().fast ?? []}
          nameOf={(m) => stripProvider(m.name)}
          metaOf={(m) => `$${fmtPrice(m.p)}${m.ctx ? ` · ${fmtTok(m.ctx)}` : ""}`}
          scoreOf={(m) => String(m.q)}
        />
        <Column
          title="Наилучшие по AA"
          note="топ по индексу"
          items={b().top ?? []}
          nameOf={(m) => stripProvider(m.name)}
          metaOf={(m) => `$${fmtPrice(m.p)} / 1M`}
          scoreOf={(m) => String(m.q)}
        />
      </div>
    </div>
  )
}

function Balance(props: { balance: any }) {
  const b = () => props.balance ?? {}
  const usedPct = () => (b().limit ? Math.min(100, Math.round((b().usage / b().limit) * 100)) : 0)
  return (
    <div class="odd-section">
      <div class="odd-section-head">
        <span class="odd-section-title">Баланс OpenRouter</span>
        <span class="odd-section-note">{b().isFreeTier ? "бесплатный тариф" : "ключ активен"}</span>
      </div>
      <div class="odd-balance">
        <div class="odd-balance-row"><span>За сегодня</span><b>{fmtMoney(b().usageDaily)}</b></div>
        <div class="odd-balance-row"><span>Использовано всего</span><b>{fmtMoney(b().usage)}</b></div>
        <div class="odd-balance-track"><span style={`width:${usedPct()}%`} /></div>
        <div class="odd-balance-cap">
          <span>{b().limit == null ? "без лимита" : `лимит ${fmtMoney(b().limit)}`}</span>
          <span>{b().limit == null ? "" : `осталось ${fmtMoney(Math.max(0, b().limit - b().usage))}`}</span>
        </div>
      </div>
    </div>
  )
}

function SummaryView(props: { ctx: any }) {
  const [data, setData] = createSignal<Summary | null>(null)
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)
  const [at, setAt] = createSignal<number>(0)

  const load = (refresh = false) => {
    setLoading(true)
    setError(null)
    props.ctx.client
      .rpc(daily)
      .summary({ refresh })
      .then((value: Summary) => {
        setData(value)
        setAt(Date.now())
      })
      .catch((err: any) => setError(String(err?.message || err)))
      .finally(() => setLoading(false))
  }

  onMount(() => {
    load()
    const timer = setInterval(() => load(), 60_000)
    onCleanup(() => clearInterval(timer))
  })

  const updated = () => {
    if (!at()) return ""
    const d = new Date(at())
    return `обновлено ${d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`
  }

  return (
    <div class="odd-root">
      <div class="odd-head">
        <div>
          <div class="odd-title">Сводка за день</div>
          <div class="odd-sub">{loading() ? "обновляю…" : updated()}</div>
        </div>
        <props.ctx.ui.IconButton icon="outline-rotate-clockwise" label="Обновить" onClick={() => load(true)} />
      </div>

      <Show when={error()}>
        <div class="odd-error">{error()}</div>
      </Show>

      <Show when={data()} fallback={<div class="odd-loading">Загружаю сводку…</div>}>
        {(d) => (
          <div class="odd-body">
            <div class="odd-cards">
              <DayCard label="Сегодня" day={d().today} accent other={d().yesterday} otherLabel="к вчера" />
              <DayCard label="Вчера" day={d().yesterday} />
            </div>

            <div class="odd-charts">
              <Donut models={d().today?.models ?? []} />
              <Projects projects={d().today?.projects ?? []} />
            </div>

            <TokenBar tokens={d().today?.tokens} />
            <Cache tokens={d().today?.tokens} />
            <Trend trend={d().trend ?? []} />
            <Scatter bench={d().openrouter?.bench} />
            <BenchColumns bench={d().openrouter?.bench} />

            <Show when={d().balance}>
              {(b) => <Balance balance={b()} />}
            </Show>

            <Show when={(d().notes ?? []).length > 0}>
              <div class="odd-note">
                <For each={d().notes}>{(n: string) => <div>{n}</div>}</For>
              </div>
            </Show>

            <div class="odd-note">{d().openrouter?.note}</div>
          </div>
        )}
      </Show>
    </div>
  )
}

export default Plugin.define({
  setup(ctx) {
    const tab = {
      id: "summary",
      title: "Сводка за день",
      pinned: true,
      closable: false as const,
      label: () => <span>Сводка</span>,
    }

    ctx.add(Style, styles)

    ctx.add(Panel, {
      id: "summary",
      region: "side",
      width: 420,
      list: () => [tab],
      render: () => <SummaryView ctx={ctx} />,
    })

    ctx.add(Command, () => ({
      id: "summary",
      title: "Сводка за день",
      description: "Деньги, токены, холодный кеш, топ моделей и цены/бенчмарки OpenRouter",
      group: "Сводка",
      section: "general",
      keywords: "daily cost tokens cache openrouter деньги токены кеш бенчмарки",
      run: () => {
        const session = ctx.sessions.current()
        if (!session) {
          ctx.toast.show({ title: "Сводка за день", description: "Сначала откройте сессию" })
          return
        }
        ctx.layout.open(`${ctx.id}:summary`, session, { tab: "select", background: true })
      },
    }))
  },
})
