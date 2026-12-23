import { chartDates, combinedShare, createLoader, createRankingLoader, dateName, defaultCountry, isValue, marketCoverage,
  metricField, monthDay, newYearColumns, newYearField, numberName, percentage, population, precisePercentage, publicSliceColumns,
  rankingPercentage, readState, regionFullName, regionName, seasonDay, seasonName, selectedShare, selectionCsv,
  stateParams, toObject } from "./data.js"
import { colorFor, dashStyles, drawChart, svgNode } from "./chart.js"
import { language, locale, message, setLanguage } from "./i18n.js"

const el = id => document.getElementById(id)
const manifestUrl = new URL("./data/manifest.json", window.location.href)
const loadSeries = createLoader(manifestUrl)
const loadRanking = createRankingLoader(manifestUrl)
const toggles = [...document.querySelectorAll(".segments button")]
const languageButtons = [...document.querySelectorAll("[data-language]")]
const italicMarkets = new Set(["by", "il", "cy"])
const newYearToggle = el("include-new-year")
const plot = el("plot")
let manifest, catalog, state, chart, selectedDate
let data = new Map()
let failures = []
let generation = 0
let rankingGeneration = 0
let lines = []
let starting = false
let rendered = false

function make(tag, text, className) {
  const element = document.createElement(tag)
  if (text != null) element.textContent = text
  if (className) element.className = className
  return element
}

function writeUrl() {
  const next = new URL(location.href)
  if (state) next.search = stateParams(state)
  if (language === "en") next.searchParams.delete("lang")
  else next.searchParams.set("lang", language)
  if (next.href !== location.href) history.replaceState(null, "", next)
}

function renderUpdateDate() {
  const date = manifest?.data_updated
  el("updated").textContent = manifest
    ? message("updated", { date: date ? dateName(date) : "—" })
    : message("loadingSnapshot")
}

function applyLanguage(value) {
  setLanguage(value)
  document.documentElement.lang = locale
  document.querySelector('meta[name="description"]').content = message("intro")
  for (const button of languageButtons) {
    button.setAttribute("aria-pressed", button.dataset.language === language)
  }
  for (const element of document.querySelectorAll("[data-text]")) {
    element.textContent = message(element.dataset.text, element.dataset)
  }
  for (const element of document.querySelectorAll("[data-aria]")) {
    element.setAttribute("aria-label", message(element.dataset.aria))
  }
  for (const paragraph of document.querySelectorAll("[data-source]")) {
    const links = new Map([...paragraph.querySelectorAll("[data-link]")].map(link => [link.dataset.link, link]))
    const parts = message(paragraph.dataset.source).split(/\{(\w+)\}/)
    paragraph.replaceChildren(...parts.map((part, index) => index % 2 ? links.get(part) : part))
  }
  renderUpdateDate()
  el("breakdown-date-label").textContent = message("chartDate")
  el("loading").textContent = message("loadingChart")
}

const bounds = () => manifest.default_season_days
const publicView = () => manifest.schema_version !== 1
const currentCutoff = () => `top${state.chart}`
const metricName = () => message(state.metric)
const chartTitle = () => message(state.includeNewYear ? "chartCombined" : "chartChristmas")
const chartInfo = () => `${message(state.frequency)} · ${message("depth", { count: state.chart })} · ${metricName()}`

function multiPicker(field, title, key, options, label, searchable) {
  const caption = make("span", title)
  const box = make("details", null, "picker")
  const button = make("summary")
  button.id = `${key}-picker`
  button.setAttribute("aria-label", title)
  const value = make("span", null, "picker-value")
  const panel = make("div", null, "picker-popover")
  const search = searchable ? make("input") : null
  const reset = searchable ? make("button", null, "picker-reset") : null
  if (search) {
    search.type = "search"
    search.placeholder = message("search")
    search.setAttribute("aria-label", message("search"))
    panel.append(search)
  }
  const list = make("div", null, "picker-options")
  list.setAttribute("aria-label", title)
  list.setAttribute("role", "group")
  const empty = make("p", message("countriesNotFound"), "picker-empty")
  empty.hidden = true
  const rows = options.map(option => {
    const name = label(option)
    const fullName = searchable ? regionFullName(option) : name
    const row = make("label")
    const check = make("input")
    check.type = "checkbox"
    if (searchable) {
      check.setAttribute("aria-label", fullName)
      row.title = fullName
    }
    const hint = make("span", null, "picker-hint")
    const nameLabel = make("span", name, "picker-name")
    if (searchable && italicMarkets.has(option)) nameLabel.classList.add("italic-market")
    row.append(check, nameLabel, hint)
    list.append(row)
    return { row, check, hint, option, name, fullName }
  })
  for (const { option, check } of rows) {
    check.addEventListener("change", () => {
      const chosen = new Set(state[key])
      if (check.checked) chosen.add(option)
      else chosen.delete(option)
      state[key] = options.filter(item => chosen.has(item))
      if (key === "seasons" && !state.seasons.includes(state.breakdown)) {
        state.breakdown = state.seasons[0]
        state.date = null
      }
      syncFilters()
      update()
    })
  }
  search?.addEventListener("input", () => {
    const query = search.value.trim().toLocaleLowerCase(locale)
    let visible = 0
    for (const { row, option, name, fullName } of rows) {
      row.hidden = !`${name} ${fullName} ${option}`.toLocaleLowerCase(locale).includes(query)
      if (!row.hidden) visible++
    }
    empty.hidden = visible !== 0
  })
  box.addEventListener("toggle", () => {
    if (!box.open) return
    for (const other of document.querySelectorAll(".picker[open]")) if (other !== box) other.open = false
    search?.focus()
  })
  box.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      box.open = false
      button.focus()
    }
  })
  panel.append(list, empty)
  if (reset) {
    reset.type = "button"
    reset.textContent = message("resetCountry", { country: label(defaultCountry(catalog)) })
    reset.addEventListener("click", () => {
      state.countries = [defaultCountry(catalog)]
      search.value = ""
      search.dispatchEvent(new Event("input"))
      box.open = false
      button.focus()
      syncFilters()
      update()
    })
    panel.append(reset)
  }
  button.append(value)
  box.append(button, panel)
  field.replaceChildren(caption, box)
  return () => {
    const chosen = state[key]
    if (reset) reset.disabled = chosen.length === 1 && chosen[0] === defaultCountry(catalog)
    value.textContent = chosen.length === 1 ? label(chosen[0]) : message("selected", { count: numberName(chosen.length) })
    const fullValue = searchable && chosen.length === 1 ? regionFullName(chosen[0]) : value.textContent
    button.setAttribute("aria-label", `${title}: ${fullValue}`)
    if (searchable) value.title = fullValue
    for (const { check, option, hint } of rows) {
      check.checked = chosen.includes(option)
      check.disabled = check.checked && chosen.length === 1
      hint.textContent = searchable ? marketCoverage(manifest, state.frequency, option, state.seasons) : ""
      hint.hidden = !hint.textContent
    }
  }
}

let pickCountries, pickSeasons
function buildPickers() {
  const regions = [...catalog.regions].sort((a, b) =>
    a === "global" ? -1 : b === "global" ? 1 : regionName(a).localeCompare(regionName(b), locale))
  pickCountries = multiPicker(el("country-field"), message("country"), "countries", regions, regionName, true)
  pickSeasons = multiPicker(el("season-field"), message("season"), "seasons", catalog.seasons, seasonName, false)
}

function syncFilters() {
  for (const button of toggles) {
    button.disabled = false
    button.setAttribute("aria-pressed", String(state[button.dataset.field]) === button.dataset.value)
  }
  newYearToggle.disabled = manifest.schema_version === 2
  if (newYearToggle.disabled) state.includeNewYear = false
  newYearToggle.checked = state.includeNewYear
  pickCountries()
  pickSeasons()
}

function materialize() {
  const [first, last] = bounds()
  const result = []
  for (const country of state.countries) {
    const bySeason = new Map()
    for (const row of data.get(country) || []) {
      if (!state.seasons.includes(row.season) || row.season_day < first || row.season_day > last) continue
      const metrics = toObject(manifest.slice_columns, row[currentCutoff()])
      const entry = {
        day: row.season_day, season: row.season, start: row.period_start, end: row.period_end, source: row.source,
        value: selectedShare(metrics, state), partial: metrics.chart_status !== "complete", metrics,
      }
      if (!bySeason.has(row.season)) bySeason.set(row.season, [])
      bySeason.get(row.season).push(entry)
    }
    state.seasons.forEach((season, index) => {
      result.push({
        country, season, color: colorFor(country, catalog), dash: dashStyles[index],
        label: `${regionName(country)} · ${seasonName(season)}`, points: bySeason.get(season) || [],
      })
    })
  }
  return result
}

function fillLegend() {
  const legend = el("legend")
  legend.replaceChildren()
  for (const line of lines) {
    const available = line.points.some(point => isValue(point.value))
    const entry = make("span", null, `legend-entry${available ? "" : " legend-unavailable"}`)
    const swatch = svgNode("svg", { width: 25, height: 12, viewBox: "0 0 25 12", class: "legend-svg", "aria-hidden": "true" })
    swatch.append(svgNode("line", { x1: 1, x2: 24, y1: 6, y2: 6, stroke: line.color,
      "stroke-width": 2.4, "stroke-linecap": "round", "stroke-dasharray": line.dash }))
    const text = line.label + (available ? "" : ` · ${message("noData")}`)
    entry.title = `${regionFullName(line.country)} · ${seasonName(line.season)}`
    entry.append(swatch, make("span", text))
    legend.append(entry)
  }
  const points = lines.flatMap(line => line.points)
  const valued = points.filter(point => isValue(point.value))
  const last = points.reduce((date, point) => point.end > date ? point.end : date, "")
  const expected = lines.reduce((sum, line) => sum + chartDates(line.season, state.frequency, bounds()).length, 0)
  const details = [message("coverage", { value: numberName(valued.length), total: numberName(expected) })]
  el("latest-chart").textContent = message("latest", { date: last ? dateName(last) : "—" })
  const partial = points.filter(point => point.partial).length
  if (partial) details.push(message("partialCount", { count: numberName(partial) }))
  const missingStreams = state.metric === "streams" && points.filter(point => point.metrics.stream_status !== "complete").length
  if (missingStreams) details.push(message("streamGaps", { count: numberName(missingStreams) }))
  el("chart-coverage").textContent = details.join(" · ")
  el("loading").textContent = message("noSelectionData")
  el("loading").hidden = valued.length > 0
  el("download").disabled = !points.length
}

function chooseDate(day) {
  const dates = availableDates()
  if (!dates.length) return
  const best = dates.reduce((winner, candidate) =>
    Math.abs(seasonDay(state.breakdown, candidate) - day) < Math.abs(seasonDay(state.breakdown, winner) - day)
      ? candidate : winner, dates[0])
  state.date = best
  renderBreakdown()
  return seasonDay(state.breakdown, best)
}

function availableDates() {
  return chartDates(state.breakdown, state.frequency, bounds())
}

function renderPlot() {
  const day = selectedDate ? seasonDay(state.breakdown, selectedDate) : null
  chart = drawChart(plot, el("tooltip"), lines, bounds(), state.frequency, day, chooseDate, chartTitle())
  chart.setSelected(day, state.breakdown)
}

function metricDetail(metrics) {
  if (state.metric === "streams") return message("streamTotal", { count: numberName(metrics.total_streams) })
  return message("positions", { count: numberName(metrics.tracks) })
}

function breakdownPie(country, point) {
  const card = make("article", null, "panel donut-card")
  card.dataset.region = country
  const heading = make("div", null, "donut-head")
  const countryName = make("h3", regionName(country))
  countryName.title = regionFullName(country)
  heading.append(countryName)
  const content = make("div", null, "donut-content")
  const figure = make("div", null, "donut-figure")
  const graphic = svgNode("svg", { viewBox: "0 0 104 104", "aria-hidden": "true" })
  const valid = isValue(point?.value)
  const color = colorFor(country, catalog)
  const remainderColor = valid ? "#dce6de" : "#e4ebe4"
  graphic.append(svgNode("circle", { cx: 52, cy: 52, r: 43, fill: "none", stroke: remainderColor, "stroke-width": 12 }))
  const center = make("strong", valid ? percentage(point.value) : "—")
  if (valid) center.title = precisePercentage(point.value)
  figure.append(graphic, center)
  const info = make("div", null, "donut-legend")
  if (valid) {
    const christmas = point.metrics[metricField(state.metric)]
    const segments = [[message("christmas"), christmas, color]]
    if (state.includeNewYear) {
      segments.push([message("newYear"), point.metrics[newYearField(state.metric)], "var(--new-year)"])
    }
    let offset = 0
    for (const [, share, fill] of segments) {
      if (share > 0) {
        graphic.append(svgNode("circle", {
          cx: 52, cy: 52, r: 43, fill: "none", stroke: fill, "stroke-width": 12, pathLength: 100,
          "stroke-dasharray": `${100 * share} 100`, "stroke-dashoffset": -100 * offset, transform: "rotate(-90 52 52)",
        }))
      }
      offset += share
    }
    segments.push([message("other"), 1 - point.value, remainderColor])
    for (const [label, value, fill] of segments) {
      const row = make("div", null, "pie-stat")
      const dot = make("i")
      dot.style.background = fill
      dot.setAttribute("aria-hidden", "true")
      const amount = make("b", percentage(value))
      amount.title = precisePercentage(value)
      row.append(dot, make("span", label), amount)
      info.append(row)
    }
    if (!publicView()) heading.append(make("span", metricDetail(point.metrics)))
  } else {
    card.classList.add("missing")
    const reason = failures.includes(country) ? "seriesError" : point ? (
      state.metric === "streams" && point.metrics.stream_status !== "complete" ? "noStreams" : "insufficient"
    ) : "noChartDate"
    info.append(make("strong", message("noData")), make("p", message(reason), "missing-text"))
  }
  if (point?.partial) {
    const partial = message("partial")
    const note = publicView() ? partial : `${partial} · ${message("positions", { count: `${point.metrics.tracks}/${state.chart}` })}`
    info.append(make("p", note, "donut-note"))
  }
  if (!publicView() && point?.metrics.unknown_tracks > 0) {
    info.append(make("p", message("unknown", { count: numberName(point.metrics.unknown_tracks) }), "donut-note"))
  }
  content.append(figure, info)
  card.append(heading, content)
  return card
}

async function renderRanking() {
  const token = ++rankingGeneration
  const list = el("rankings-bars")
  const status = el("rankings-status")
  const retry = el("retry-rankings")
  list.replaceChildren()
  retry.hidden = true
  status.textContent = message(selectedDate ? "loadingRanking" : "noSelectionData")
  if (!selectedDate) return
  try {
    const rows = await loadRanking(manifest, state, selectedDate)
    if (token !== rankingGeneration) return
    status.textContent = rows.length ? "" : message("noComparable")
    for (const [region, christmas, partial, newYear] of rows) {
      const row = make("li", null, "ranking-row")
      const name = make("span", null, "ranking-country")
      const countryName = make("span", regionName(region), "ranking-country-name")
      countryName.title = regionFullName(region)
      name.append(countryName)
      if (partial) name.append(make("small", message("partial"), "ranking-partial"))
      const track = make("span", null, "ranking-track")
      track.setAttribute("aria-hidden", "true")
      const christmasBar = make("span", null, "ranking-fill")
      christmasBar.style.inlineSize = `${100 * christmas}%`
      track.append(christmasBar)
      if (state.includeNewYear) {
        const newYearBar = make("span", null, "ranking-fill ranking-new-year")
        newYearBar.style.inlineSize = `${100 * newYear}%`
        track.append(newYearBar)
      }
      const share = state.includeNewYear ? combinedShare(christmas, newYear) : christmas
      const value = make("strong", rankingPercentage(share), "ranking-share")
      value.title = state.includeNewYear
        ? message("rankDetail", { total: precisePercentage(share), christmas: precisePercentage(christmas), newYear: precisePercentage(newYear) })
        : precisePercentage(share)
      if (state.includeNewYear) value.setAttribute("aria-label", value.title)
      row.append(name, track, value)
      list.append(row)
    }
  } catch {
    if (token !== rankingGeneration) return
    status.textContent = message("rankingError")
    retry.hidden = false
  }
}

function renderBreakdown() {
  const season = el("breakdown-season")
  season.replaceChildren(...state.seasons.map(year => new Option(seasonName(year), year)))
  season.value = String(state.breakdown)
  el("breakdown-season-field").hidden = state.seasons.length === 1
  const dates = availableDates()
  const candidates = lines.filter(line => line.season === state.breakdown).flatMap(line => line.points)
  if (!dates.includes(state.date)) state.date = null
  const latest = (points) => points.reduce((last, point) => point.end > last ? point.end : last, "")
  selectedDate = state.date || latest(candidates) || null
  const select = el("breakdown-date")
  const dateOptions = dates.map(day => new Option(dateName(day), day))
  if (!selectedDate) dateOptions.unshift(new Option(message("selectDate"), ""))
  select.replaceChildren(...dateOptions)
  select.value = selectedDate || ""
  select.disabled = !dates.length
  el("breakdown-date-label").textContent = message(state.frequency === "daily" ? "chartDate" : "weekEnding")
  const sample = candidates.find(point => point.end === selectedDate)
  const dateText = selectedDate ? state.frequency === "weekly" && sample
    ? `${monthDay(sample.start)} – ${dateName(selectedDate)}`
    : dateName(selectedDate) : message("noDates")
  el("breakdown-subtitle").textContent = `${dateText} · ${metricName()}`
  el("rankings-subtitle").textContent = `${dateText} · ${chartInfo()}`
  const rows = state.countries.map(country => ({
    country,
    point: lines.find(line => line.country === country && line.season === state.breakdown)?.points.find(point => point.end === selectedDate),
  }))
  rows.sort((a, b) => (b.point?.value ?? -1) - (a.point?.value ?? -1) || regionName(a.country).localeCompare(regionName(b.country), locale))
  el("donuts").replaceChildren(...rows.map(({ country, point }) => breakdownPie(country, point)))
  renderRanking()
  renderPlotSelection()
  writeUrl()
}

function renderPlotSelection() {
  if (chart) chart.setSelected(selectedDate ? seasonDay(state.breakdown, selectedDate) : null, state.breakdown)
}

async function update() {
  const token = ++generation
  ++rankingGeneration
  const { countries, frequency } = state
  rendered = false
  el("loading").textContent = message("loadingChart")
  el("loading").hidden = false
  el("tooltip").hidden = true
  plot.querySelector("svg")?.remove()
  chart = null
  el("legend").replaceChildren()
  el("chart-coverage").textContent = ""
  el("latest-chart").textContent = ""
  el("donuts").replaceChildren()
  el("rankings-bars").replaceChildren()
  el("rankings-subtitle").textContent = ""
  el("rankings-status").textContent = message("loadingRanking")
  el("retry-rankings").hidden = true
  el("download").disabled = true
  el("breakdown-date").disabled = true
  el("series-error").hidden = true
  el("chart-title").textContent = chartTitle()
  el("rankings-title").textContent = message(state.includeNewYear ? "rankCombined" : "rankChristmas")
  el("ranking-music-legend").hidden = !state.includeNewYear
  el("chart-subtitle").textContent = chartInfo()
  const loaded = await Promise.allSettled(countries.map(country => loadSeries(manifest, frequency, country)))
  if (token !== generation) return
  data = new Map()
  failures = []
  loaded.forEach((result, index) => {
    const country = countries[index]
    if (result.status === "fulfilled") data.set(country, result.value)
    else failures.push(country)
  })
  el("series-error").hidden = failures.length === 0
  el("series-message").textContent = failures.length
    ? message("multipleSeriesError", { countries: failures.map(regionName).join(", ") }) : ""
  lines = materialize()
  fillLegend()
  renderBreakdown()
  renderPlot()
  rendered = true
}

async function start() {
  if (starting) return
  starting = true
  el("boot-error").hidden = true
  try {
    const response = await fetch(manifestUrl)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const index = await response.json()
    if (![1, 2, 3].includes(index.schema_version) || !index.seasons?.length
        || !Array.isArray(index.chart_columns) || !Array.isArray(index.slice_columns) || !index.series) {
      throw new Error("Unrecognised data format")
    }
    const columns = index.schema_version === 3 ? [...publicSliceColumns, ...newYearColumns] : publicSliceColumns
    if (index.schema_version !== 1 && (index.slice_columns.length !== columns.length
        || index.slice_columns.some((column, i) => column !== columns[i]))) {
      throw new Error("Unrecognised public chart fields")
    }
    manifest = index
    catalog = population(manifest)
    if (!catalog.regions.length) throw new Error("No chart series in manifest")
    state = readState(new URLSearchParams(location.search), catalog)
    buildPickers()
    renderUpdateDate()
    el("copy-link").disabled = false
    syncFilters()
    await update()
  } catch (error) {
    console.error(error)
    el("boot-message").textContent = message("couldNotOpen")
    el("boot-error").hidden = false
    el("updated").textContent = message("snapshotUnavailable")
    el("rankings-status").textContent = message("snapshotUnavailable")
    el("loading").textContent = message("chartUnavailable")
    el("loading").hidden = false
  } finally {
    starting = false
  }
}

function downloadCsv() {
  const url = URL.createObjectURL(new Blob(["\uFEFF", selectionCsv(lines, state, manifest)], { type: "text/csv;charset=utf-8" }))
  const link = make("a")
  link.href = url
  const suffix = state.includeNewYear ? "-with-new-year" : ""
  link.download = `christmas-music-${state.frequency}-top${state.chart}-${state.metric}${suffix}.csv`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

for (const button of toggles) {
  button.addEventListener("click", () => {
    const { field, value } = button.dataset
    const next = field === "chart" ? Number(value) : value
    if (state[field] === next) return
    state[field] = next
    syncFilters()
    update()
  })
}
for (const button of languageButtons) {
  button.addEventListener("click", () => {
    if (button.dataset.language === language) return
    applyLanguage(button.dataset.language)
    writeUrl()
    if (!state) return start()
    buildPickers()
    syncFilters()
    update()
  })
}
newYearToggle.addEventListener("change", () => {
  state.includeNewYear = newYearToggle.checked
  update()
})
el("breakdown-season").addEventListener("change", event => {
  state.breakdown = Number(event.target.value)
  state.date = null
  if (rendered) renderBreakdown()
})
el("breakdown-date").addEventListener("change", event => {
  state.date = event.target.value || null
  renderBreakdown()
})
el("download").addEventListener("click", downloadCsv)
el("retry-rankings").addEventListener("click", renderRanking)
el("copy-link").addEventListener("click", async () => {
  writeUrl()
  const button = el("copy-link")
  const label = button.querySelector("[data-text]")
  try {
    await navigator.clipboard.writeText(location.href)
    label.textContent = message("copiedLink")
    el("copy-message").textContent = message("copiedLink")
    setTimeout(() => { label.textContent = message("copyLink") }, 1800)
  } catch {
    window.prompt(message("copyPrompt"), location.href)
  }
})
el("retry-manifest").addEventListener("click", start)
el("retry-series").addEventListener("click", update)
el("filters").addEventListener("submit", event => event.preventDefault())
document.addEventListener("click", event => {
  if (!event.target.closest(".picker")) {
    for (const picker of document.querySelectorAll(".picker[open]")) picker.open = false
  }
})
window.addEventListener("popstate", () => {
  const params = new URLSearchParams(location.search)
  applyLanguage(params.get("lang"))
  if (!state) return
  state = readState(params, catalog)
  buildPickers()
  syncFilters()
  update()
})
let previousWidth = 0
new ResizeObserver(() => {
  if (rendered && plot.clientWidth !== previousWidth) {
    previousWidth = plot.clientWidth
    renderPlot()
  }
}).observe(plot)

applyLanguage(new URLSearchParams(location.search).get("lang"))
start()
