import { useRef, useState, type MouseEvent } from "react";
import { SUMMARY_MODALITIES, SUMMARY_ROWS, SUMMARY_TABLE_ROWS } from "../data/summary";
import { releasePoints, releasePlotLayout, releaseFamilies } from "../data/releasePlot";
import { plotMethodology } from "../data/plotMethodology";
import { PlotCopyButton } from "./PlotCopyButton";
import { PlotFooter } from "./PlotFooter";
import { PlotModelLogo } from "./PlotModelLogo";

const POINTS = releasePoints(SUMMARY_ROWS);
const REFERENCE = SUMMARY_TABLE_ROWS.find((row) => row.kind === "specialist-reference");
const FAMILIES = releaseFamilies(POINTS);
const TITLE = "Surgical Intelligence Index: How well do LLMs perform against specialized models across surgical tasks?";
const SUBTITLE = "Historical performance";
const METHODOLOGY = plotMethodology(SUMMARY_MODALITIES);
const HEIGHT = 480;
const LEGEND_WIDTH = 328;
const LEGEND_COLUMNS = 3;
const LEGEND_ROW_HEIGHT = 28;
const LEGEND_DIVIDER = Math.ceil(FAMILIES.length / LEGEND_COLUMNS) * LEGEND_ROW_HEIGHT + 14;
const LEGEND_HEIGHT = LEGEND_DIVIDER + (REFERENCE?.total != null ? 42 : 6);
const LAYOUTS = [
  { width: 920, className: "release-plot-wide", layout: releasePlotLayout(POINTS, 920, HEIGHT) },
  { width: 680, className: "release-plot-medium", layout: releasePlotLayout(POINTS, 680, HEIGHT) },
  { width: 360, className: "release-plot-compact", layout: releasePlotLayout(POINTS, 360, HEIGHT) },
];
const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const tickFormat = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const monthFormat = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });

export function ReleaseDatePlot() {
  const [activeId, setActiveId] = useState<string | null>(null);
  const plotRef = useRef<SVGSVGElement>(null);
  return <figure className="release-plot" aria-labelledby="release-plot-heading"
    onPointerLeave={() => setActiveId(null)}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setActiveId(null); }}
    onKeyDown={(event) => { if (event.key === "Escape") setActiveId(null); }}>
    <figcaption>
      <h3 id="release-plot-heading">{TITLE}</h3>
      <PlotCopyButton plotRef={plotRef} title={TITLE} subtitle={SUBTITLE} methodology={METHODOLOGY} />
      <p className="release-subtitle">{SUBTITLE}</p>
    </figcaption>
    {LAYOUTS.map(({ width, className, layout }) => {
      const compact = width === 360;
      const insetX = layout.bounds.left + 12;
      const insetY = layout.bounds.top + 12;
      const above = insetX + LEGEND_WIDTH > layout.bounds.right - 12 ||
        layout.points.some(({ x, y }) => x < insetX + LEGEND_WIDTH + 14 && y < insetY + LEGEND_HEIGHT + 14);
      const top = above ? -LEGEND_HEIGHT - 4 : 0;
      const legendX = above ? (width - LEGEND_WIDTH) / 2 : insetX;
      const legendY = above ? top + 2 : insetY;
      const active = layout.points.find((point) => point.id === activeId);
      const tooltipWidth = 238;
      const tooltipX = active ? Math.max(12, Math.min(width - tooltipWidth - 12, active.x - tooltipWidth / 2)) : 0;
      const tooltipY = active ? (active.y > 140 ? active.y - 97 : active.y + 20) : 0;
      const selectNearest = (event: MouseEvent<SVGSVGElement>) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const x = (event.clientX - rect.left) * width / rect.width;
        const y = top + (event.clientY - rect.top) * (HEIGHT - top) / rect.height;
        let distance = (24 * width / rect.width) ** 2;
        let id: string | null = null;
        for (const point of layout.points) {
          const next = (point.x - x) ** 2 + (point.y - y) ** 2;
          if (next < distance) { distance = next; id = point.id; }
        }
        setActiveId(id);
      };
      return <svg key={width} ref={width === 920 ? plotRef : undefined} className={className} viewBox={`0 ${top} ${width} ${HEIGHT - top}`} role="group" aria-label="Surgical Intelligence Index by model release date" data-axis-max="1"
        onMouseMove={selectNearest} onClick={(event) => { if (event.detail > 0) selectNearest(event); }}>
        {layout.yTicks.map((tick) => <g key={tick}>
          <line x1={layout.bounds.left} x2={layout.bounds.right} y1={layout.y(tick)} y2={layout.y(tick)} className="release-grid" />
          <text x={layout.bounds.left - 12} y={layout.y(tick)} dy="0.35em" textAnchor="end" className="release-tick">{tick.toFixed(2)}</text>
        </g>)}
        {layout.xTicks.map((tick, index) => <g key={tick}>
          <line x1={layout.x(tick)} x2={layout.x(tick)} y1={layout.bounds.top} y2={layout.bounds.bottom} className="release-grid release-grid-vertical" />
          <text x={layout.x(tick)} y={layout.bounds.bottom + (compact ? 21 : 25)} textAnchor={index === layout.xTicks.length - 1 ? "end" : "middle"} className="release-tick">
            {compact ? <><tspan x={layout.x(tick)}>{monthFormat.format(tick)}</tspan><tspan x={layout.x(tick)} dy="19">{new Date(tick).getUTCFullYear()}</tspan></> : tickFormat.format(tick)}
          </text>
        </g>)}
        {REFERENCE?.total != null ? <g className="release-reference" data-reference-model={REFERENCE.id} data-reference-score={REFERENCE.total}>
          <title>{`${REFERENCE.model}: composite specialist reference (${REFERENCE.total.toFixed(3)}), not a dated model release`}</title>
          <line x1={layout.bounds.left} x2={layout.bounds.right} y1={layout.y(REFERENCE.total)} y2={layout.y(REFERENCE.total)} className="release-reference-line" />
        </g> : null}
        <text x={(layout.bounds.left + layout.bounds.right) / 2} y={layout.bounds.bottom + (compact ? 64 : 54)} textAnchor="middle" className="release-axis-label">Release date</text>
        <g className="release-family-legend" role="group" aria-label="Model families" transform={`translate(${legendX} ${legendY})`}>
          <rect className="release-family-legend-box" width={LEGEND_WIDTH} height={LEGEND_HEIGHT} rx="7" />
          {FAMILIES.map((family, index) => <g key={family.provider} data-family={family.provider}
            transform={`translate(${index % LEGEND_COLUMNS * 96} ${23 + Math.floor(index / LEGEND_COLUMNS) * LEGEND_ROW_HEIGHT})`}>
            <PlotModelLogo provider={family.provider} x={24} y={0} />
            <text x="40" y="0" dy="0.35em">{family.label}</text>
          </g>)}
          {REFERENCE?.total != null ? <g className="release-reference-key" role="img"
            aria-label="SDSC/UChicago specialist model" transform={`translate(0 ${LEGEND_DIVIDER})`}>
            <title>{`${REFERENCE.model}: composite specialist reference (${REFERENCE.total.toFixed(3)})`}</title>
            <line x1="15" x2={LEGEND_WIDTH - 15} className="release-legend-divider" />
            <line x1="15" x2="34" y1="21" y2="21" className="release-reference-line" />
            <text x="40" y="21" dy="0.35em">SDSC/UChicago specialist model</text>
          </g> : null}
        </g>
        {layout.points.map((point) => <g key={point.id} className="release-point" role="button" tabIndex={0}
          aria-label={`${point.model}, released ${dateFormat.format(point.releasedAt)}, index ${point.total.toFixed(3)}`}
          aria-pressed={activeId === point.id} data-model={point.id} data-release-date={point.release.date} data-total={point.total}
          onFocus={() => setActiveId(point.id)}
          onClick={() => setActiveId(point.id)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setActiveId(point.id); }
          }}>
          <title>{`${point.model}\n${dateFormat.format(point.releasedAt)}\nIndex: ${point.total.toFixed(3)}`}</title>
          <circle cx={point.x} cy={point.y} r="13" fill="transparent" />
          <PlotModelLogo provider={point.provider} x={point.x} y={point.y} />
          <circle className="release-focus-ring" cx={point.x} cy={point.y} r="14" />
        </g>)}
        {active ? <g className="release-tooltip" transform={`translate(${tooltipX} ${tooltipY})`} aria-hidden="true">
          <rect width={tooltipWidth} height="80" rx="4" />
          <text x="14" y="23" className="release-tooltip-name">{active.model}</text>
          <text x="14" y="45">{dateFormat.format(active.releasedAt)}</text>
          <text x="14" y="65">Index <tspan fontWeight="650">{active.total.toFixed(3)}</tspan></text>
        </g> : null}
      </svg>;
    })}
    <PlotFooter methodology={METHODOLOGY} />
  </figure>;
}
