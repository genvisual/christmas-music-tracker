const dayMs = 86_400_000
const dateFormatter = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
const shortDate = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" })
const regionLabels = new Intl.DisplayNames(["en"], { type: "region" })
const percents = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 })
const rankingPercents = new Intl.NumberFormat("en", {
  style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1,
})
const precisePercents = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 4 })

export const publicSliceColumns = Object.freeze([
  "christmas_track_share", "christmas_stream_share", "chart_status", "stream_status",
])
export const newYearColumns = Object.freeze(["new_year_track_share", "new_year_stream_share"])

export const regionName = code => code === "global" ? "Global" : regionLabels.of(code.toUpperCase())
export const seasonName = season => `${season}/${String(season + 1).slice(-2)}`
export const dateName = iso => dateFormatter.format(new Date(iso + "T00:00:00Z"))
export const monthDay = iso => shortDate.format(new Date(iso + "T00:00:00Z"))
export const percentage = value => value > 0 && value < 0.001 ? "<0.1%" : percents.format(value)
export const rankingPercentage = value => rankingPercents.format(value)
export const precisePercentage = value => precisePercents.format(value)
export const metricField = metric => metric === "tracks" ? "christmas_track_share" : "christmas_stream_share"
export const isValue = value => typeof value === "number" && Number.isFinite(value)
export const toObject = (columns, values) => Object.fromEntries(columns.map((key, index) => [key, values[index]]))

export const newYearField = metric => metric === "tracks" ? newYearColumns[0] : newYearColumns[1]

export function combinedShare(christmas, newYear) {
  if (!isValue(christmas) || !isValue(newYear)) return null
  return Math.min(1, Math.round((christmas + newYear) * 1e6) / 1e6)
}

export function selectedShare(metrics, { metric, includeNewYear }) {
  const christmas = metrics[metricField(metric)]
  return includeNewYear ? combinedShare(christmas, metrics[newYearField(metric)]) : christmas
}

export function seasonDay(season, iso) {
  const time = Date.parse(iso + "T00:00:00Z")
  return (time - Date.UTC(season, 7, 15)) / dayMs
}

export function isoDay(season, day) {
  return new Date(Date.UTC(season, 7, 15) + day * dayMs).toISOString().slice(0, 10)
}

export function chartDates(season, frequency, bounds) {
  const days = []
  for (let day = bounds[0]; day <= bounds[1]; day++) {
    const iso = isoDay(season, day)
    if (frequency === "daily" || new Date(iso + "T00:00:00Z").getUTCDay() === 4) days.push(iso)
  }
  return days
}

export function population(manifest) {
  const regions = [...new Set(Object.values(manifest.series).flatMap(Object.keys))]
  regions.sort((a, b) => a === "global" ? -1 : b === "global" ? 1 : regionName(a).localeCompare(regionName(b), "en"))
  return { regions, seasons: [...manifest.seasons].sort((a, b) => b - a) }
}

export const defaultCountry = catalog => catalog.regions.includes("global") ? "global" : catalog.regions[0]

export function marketCoverage(manifest, frequency, country, seasons) {
  const series = manifest.series[frequency]?.[country]
  if (!series) return "No series"
  const observed = series.main_seasons
  if (!observed) return ""
  if (!observed.length) return "No Oct–Jan data"
  return seasons.some(season => observed.includes(season)) ? "" : `Latest ${seasonName(Math.max(...observed))}`
}

export function readState(params, catalog) {
  const selected = (key, options, defaults, convert) => {
    const values = new Set((params.get(key) || "").split(",").map(convert))
    const valid = options.filter(value => values.has(value))
    return valid.length ? valid : defaults
  }
  const seasons = selected("season", catalog.seasons, catalog.seasons.slice(0, 1), Number)
  const date = params.get("date")
  const season = Number(params.get("breakdown"))
  return {
    countries: selected("country", catalog.regions, [defaultCountry(catalog)], String),
    seasons,
    frequency: params.get("frequency") === "weekly" ? "weekly" : "daily",
    chart: params.get("chart") === "200" ? 200 : 50,
    metric: params.get("metric") === "streams" ? "streams" : "tracks",
    includeNewYear: params.get("new-year") === "1",
    breakdown: seasons.includes(season) ? season : seasons[0],
    date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
  }
}

export function stateParams(state) {
  const params = new URLSearchParams({
    country: state.countries.join(","), season: state.seasons.join(","), frequency: state.frequency,
    chart: state.chart, metric: state.metric, breakdown: state.breakdown,
  })
  if (state.date) params.set("date", state.date)
  if (state.includeNewYear) params.set("new-year", "1")
  return params
}

export function segments(rows, spacing) {
  const result = []
  let current = []
  for (const row of rows) {
    if (!isValue(row.value) || current.length && row.day - current.at(-1).day !== spacing) {
      if (current.length) result.push(current)
      current = []
    }
    if (isValue(row.value)) current.push(row)
  }
  if (current.length) result.push(current)
  return result
}

export function csvLine(fields) {
  return fields.map(field => field == null ? "" : /[",\r\n]/.test(String(field))
    ? `"${String(field).replaceAll('"', '""')}"` : String(field)).join(",")
}

export function selectionCsv(lines, state, manifest) {
  const scoped = manifest.schema_version !== 2
  const columns = manifest.schema_version === 3 ? [...publicSliceColumns, ...newYearColumns]
    : manifest.schema_version === 2 ? publicSliceColumns : manifest.slice_columns
  const scope = state.includeNewYear ? "christmas_and_new_year" : "christmas"
  const names = ["region", "country", "season", "frequency", "cutoff", "metric", "period_start",
    "period_end", "season_day", "source", ...(scoped ? ["music_scope"] : []), "selected_share", ...columns]
  const csv = [csvLine(names)]
  for (const line of lines) {
    for (const point of line.points) {
      csv.push(csvLine([line.country, regionName(line.country), seasonName(line.season), state.frequency,
        state.chart, state.metric, point.start, point.end, point.day, point.source, ...(scoped ? [scope] : []), point.value,
        ...columns.map(name => point.metrics[name])]))
    }
  }
  return csv.join("\r\n") + "\r\n"
}

function seriesCache(fetcher) {
  const cache = new Map()
  return (url, validate) => {
    if (!cache.has(url.href)) {
      const pending = fetcher(url).then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json()
      }).then(validate).catch(error => {
        cache.delete(url.href)
        throw error
      })
      cache.set(url.href, pending)
    }
    return cache.get(url.href)
  }
}

export function createLoader(manifestUrl, fetcher = fetch) {
  const load = seriesCache(fetcher)
  return (manifest, frequency, region) => {
    const index = manifest.series[frequency]?.[region]
    if (!index) return Promise.resolve([])
    return load(new URL(index.path, manifestUrl), data => {
      if (data.region !== region || data.frequency !== frequency || !Array.isArray(data.rows)
          || data.rows.length !== index.charts) {
        throw new Error("Series does not match its manifest")
      }
      return data.rows.map(values => toObject(manifest.chart_columns, values))
    })
  }
}

export function createRankingLoader(manifestUrl, fetcher = fetch) {
  const load = seriesCache(fetcher)
  return async (manifest, state, date) => {
    const { frequency, breakdown, chart, metric, includeNewYear } = state
    const path = manifest.rankings?.[frequency]?.[breakdown]
    if (!path || !date) return []
    const dates = await load(new URL(path, manifestUrl), data => {
      if (data.frequency !== frequency || data.season !== breakdown || !data.dates) {
        throw new Error("Rankings do not match their manifest")
      }
      return data.dates
    })
    return dates[date]?.[`${chart}-${metric}${includeNewYear ? "-combined" : ""}`] || []
  }
}
