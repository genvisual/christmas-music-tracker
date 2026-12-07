import { dateName, isValue, isoDay, monthDay, precisePercentage, segments } from "./data.js"

const ns = "http://www.w3.org/2000/svg"
export function svgNode(name, attributes, content) {
  const element = document.createElementNS(ns, name)
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value)
  if (content !== undefined) element.textContent = content
  return element
}

export const dashStyles = [
  "", "8 5", "2 4", "11 4 2 4", "5 3", "12 5 5 5", "2 3 7 3", "15 5", "4 3 2 3", "10 3 2 3 2 3", "1 3",
]

const favColors = {
  global: "#722832", us: "#087c67", gb: "#7650ab", de: "#ac5d19", dk: "#55744c", no: "#435e8d",
  jp: "#126c86", kz: "#636930", pl: "#b23537", ph: "#785134", se: "#46770f",
}

export function colorFor(country, catalog) {
  if (favColors[country]) return favColors[country]
  return `hsl(${(catalog.regions.indexOf(country) * 137.508 + 93) % 360} 63% 36%)`
}

export function drawChart(plot, tooltip, lines, bounds, frequency, selectedDay, onSelect, musicName) {
  plot.querySelector("svg")?.remove()
  tooltip.hidden = true
  const width = Math.max(230, plot.clientWidth)
  const height = plot.clientHeight
  const compact = width < 510
  const frame = { left: compact ? 45 : 58, right: width - (compact ? 25 : 35), top: 25, bottom: height - 34 }
  const [first, last] = bounds
  const x = day => frame.left + (frame.right - frame.left) * (day - first) / (last - first)
  const y = value => frame.bottom - (frame.bottom - frame.top) * value
  const svg = svgNode("svg", { viewBox: `0 0 ${width} ${height}`, role: "group", "aria-label": `${musicName} share by calendar date` })
  const hasValues = lines.some(line => line.points.some(point => isValue(point.value)))

  for (const tick of [0, .25, .5, .75, 1]) {
    const position = y(tick)
    svg.append(svgNode("line", { x1: frame.left, x2: frame.right, y1: position, y2: position, class: tick ? "grid-line" : "axis-line" }))
    svg.append(svgNode("text", { x: frame.left - 9, y: position + 4, "text-anchor": "end", class: "axis-label" }, `${tick * 100}%`))
  }
  svg.append(svgNode("line", { x1: frame.left, x2: frame.left, y1: frame.top, y2: frame.bottom, class: "axis-line" }))
  const ticks = compact ? [61, 92, 122, 153] : [61, 78, 92, 108, 122, 139, 153]
  for (const day of ticks) {
    svg.append(svgNode("text", { x: x(day), y: frame.bottom + 22, "text-anchor": "middle", class: "axis-label" }, monthDay(isoDay(2025, day))))
  }
  for (const [day, label] of [[131, "December 24"], [132, "December 25"], [139, "January 1"]]) {
    const line = svgNode("line", { x1: x(day), x2: x(day), y1: frame.top, y2: frame.bottom, class: "holiday-line" })
    line.append(svgNode("title", {}, label))
    svg.append(line)
  }
  for (const line of lines) {
    const parts = segments(line.points, frequency === "daily" ? 1 : 7)
    if (!parts.length) continue
    const geometry = parts.filter(points => points.length > 1).map(points => points.map((point, index) =>
      `${index === 0 ? "M" : "L"}${x(point.day).toFixed(1)},${y(point.value).toFixed(1)}`).join(" ")).join(" ")
    const graph = svgNode("g", { class: "country-series", "data-region": line.country, "data-season": line.season, "data-segments": parts.length })
    if (geometry) graph.append(svgNode("path", {
      d: geometry, fill: "none", stroke: line.color, "stroke-width": 2.25, "stroke-linecap": "round",
      "stroke-linejoin": "round", "stroke-dasharray": line.dash,
    }))
    for (const [point] of parts.filter(part => part.length === 1)) {
      graph.append(svgNode("circle", { cx: x(point.day), cy: y(point.value), r: 2.7, fill: line.color }))
    }
    svg.append(graph)
  }
  const selected = svgNode("line", { y1: frame.top, y2: frame.bottom, class: "selection-line" })
  const selectedDots = svgNode("g", {})
  const hover = svgNode("line", { y1: frame.top, y2: frame.bottom, class: "hover-line", visibility: "hidden" })
  svg.append(selected, selectedDots, hover)
  const byDay = lines.map(line => ({ ...line, points: new Map(line.points.map(point => [point.day, point])) }))
  let activeDay = selectedDay
  function setSelected(day, season) {
    activeDay = day
    const visible = isValue(day) && day >= first && day <= last && hasValues
    selected.setAttribute("visibility", visible ? "visible" : "hidden")
    selectedDots.replaceChildren()
    if (!visible) return
    selected.setAttribute("x1", x(day))
    selected.setAttribute("x2", x(day))
    for (const line of byDay) {
      const point = line.points.get(day)
      if (line.season === season && isValue(point?.value)) {
        selectedDots.append(svgNode("circle", { cx: x(day), cy: y(point.value), r: 4, fill: line.color, stroke: "white", "stroke-width": 1.5 }))
      }
    }
  }
  function showHover(day, top) {
    const hits = byDay.flatMap(line => {
      let point = line.points.get(day)
      if (!point && frequency === "weekly") {
        for (let shift = 1; shift <= 3 && !point; shift++) point = line.points.get(day - shift) || line.points.get(day + shift)
      }
      return point ? [{ line, point }] : []
    })
    hover.setAttribute("visibility", "visible")
    hover.setAttribute("x1", x(day))
    hover.setAttribute("x2", x(day))
    const title = document.createElement("strong")
    title.textContent = monthDay(isoDay(2025, day))
    const list = document.createElement("ul")
    for (const { line, point } of hits.slice(0, 8)) {
      const item = document.createElement("li")
      const name = document.createElement("span")
      name.textContent = line.label
      name.style.color = line.color
      const value = document.createElement("span")
      value.className = "tooltip-value"
      value.textContent = isValue(point.value) ? precisePercentage(point.value) : "No data"
      const period = document.createElement("small")
      period.textContent = point.start === point.end ? dateName(point.end) : `${monthDay(point.start)} – ${dateName(point.end)}`
      if (point.partial) period.textContent += " · Partial chart"
      item.append(name, value, period)
      list.append(item)
    }
    const extra = document.createElement("span")
    extra.textContent = hits.length ? hits.length > 8 ? `+${hits.length - 8} more series` : "" : "No data"
    tooltip.replaceChildren(title, list, extra)
    tooltip.hidden = false
    tooltip.style.left = `${Math.max(5, Math.min(x(day) + 12, width - tooltip.offsetWidth - 5))}px`
    tooltip.style.top = `${Math.max(2, Math.min(top + 12, height - tooltip.offsetHeight - 3))}px`
  }
  function hideHover() {
    tooltip.hidden = true
    hover.setAttribute("visibility", "hidden")
  }
  function pointer(event) {
    const rect = svg.getBoundingClientRect()
    const cursor = (event.clientX - rect.left) * width / rect.width
    const day = Math.round(first + (last - first) * (cursor - frame.left) / (frame.right - frame.left))
    return Math.max(first, Math.min(last, day))
  }
  const hit = svgNode("rect", {
    x: frame.left, y: frame.top, width: frame.right - frame.left, height: frame.bottom - frame.top,
    class: "plot-hit", tabindex: 0, role: "button", "aria-label": "Select a date on the chart. Use left and right arrow keys to move by chart period.",
  })
  hit.addEventListener("pointermove", event => {
    if (event.pointerType !== "touch") showHover(pointer(event), event.clientY - svg.getBoundingClientRect().top)
  })
  hit.addEventListener("pointerleave", hideHover)
  hit.addEventListener("blur", hideHover)
  hit.addEventListener("click", event => onSelect(pointer(event)))
  hit.addEventListener("keydown", event => {
    const step = frequency === "daily" ? 1 : 7
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault()
      const picked = onSelect(Math.min(last, Math.max(first, (activeDay ?? first) + (event.key === "ArrowLeft" ? -step : step))))
      if (picked !== undefined) showHover(picked, frame.top)
    }
  })
  svg.append(hit)
  plot.prepend(svg)
  return { setSelected }
}
