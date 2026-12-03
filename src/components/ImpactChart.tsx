import { useState } from 'react';
import type { ImpactCurvePoint } from '../lib/types.ts';
import { formatUsd } from '../lib/format.ts';

interface ImpactChartProps {
  points: ImpactCurvePoint[];
  positionUsd: number;
  safeClipUsd: number;
}

export function ImpactChart({ points, positionUsd, safeClipUsd }: ImpactChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 rounded-md">
        No pool reserve data available to render price impact curve.
      </div>
    );
  }

  const width = 560;
  const height = 220;
  const pad = { top: 22, right: 16, bottom: 32, left: 44 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxX = Math.max(points[points.length - 1].sellUsd, positionUsd, 1000);
  const maxY = Math.min(
    100,
    Math.max(
      10,
      ...points.map((p) => p.singlePoolImpactPct),
      ...points.map((p) => p.splitRouteImpactPct),
    ) * 1.1,
  );

  const xScale = (val: number) => pad.left + Math.min(1, Math.max(0, val / maxX)) * plotW;
  const yScale = (pct: number) => pad.top + plotH - Math.min(1, Math.max(0, pct / maxY)) * plotH;

  const singlePath = [
    `M ${xScale(0).toFixed(1)} ${yScale(0).toFixed(1)}`,
    ...points.map((p) => `L ${xScale(p.sellUsd).toFixed(1)} ${yScale(p.singlePoolImpactPct).toFixed(1)}`),
  ].join(' ');

  const splitPath = [
    `M ${xScale(0).toFixed(1)} ${yScale(0).toFixed(1)}`,
    ...points.map((p) => `L ${xScale(p.sellUsd).toFixed(1)} ${yScale(p.splitRouteImpactPct).toFixed(1)}`),
  ].join(' ');

  const posX = xScale(positionUsd);
  const safeX = xScale(safeClipUsd);
  const twoPctY = yScale(2);

  const yTicks = [0, maxY * 0.5, maxY];
  const xTicks = [0, maxX * 0.5, maxX];
  const activePt = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
        <span className="font-medium text-slate-900 dark:text-slate-100">
          {activePt
            ? `At ${formatUsd(activePt.sellUsd, true)}: Split -${activePt.splitRouteImpactPct.toFixed(2)}% vs Single -${activePt.singlePoolImpactPct.toFixed(2)}%`
            : 'Price Impact Curve (% Slippage vs Exit Size)'}
        </span>
        <div className="flex items-center gap-4 font-mono">
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5 bg-teal-600 dark:bg-teal-400" />
            Split route
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5 border-t border-dashed border-rose-500" />
            Single pool
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        onMouseLeave={() => setHoverIdx(null)}
        className="w-full h-auto border border-slate-200 dark:border-slate-800 rounded-md bg-slate-50/50 dark:bg-[#090B0F]"
        role="img"
        aria-label="Price impact curve comparing single-pool dump vs multi-pool split route"
      >
        {yTicks.map((t, i) => (
          <g key={i}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={yScale(t)}
              y2={yScale(t)}
              stroke="currentColor"
              className="text-slate-200 dark:text-slate-800"
              strokeWidth="1"
            />
            <text
              x={pad.left - 6}
              y={yScale(t) + 3}
              textAnchor="end"
              className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
            >
              {t.toFixed(0)}%
            </text>
          </g>
        ))}

        {maxY >= 2 && (
          <line
            x1={pad.left}
            x2={width - pad.right}
            y1={twoPctY}
            y2={twoPctY}
            stroke="#d97706"
            strokeDasharray="3 3"
            strokeWidth="1"
            opacity="0.7"
          />
        )}

        {safeClipUsd > 0 && safeClipUsd <= maxX && (
          <g>
            <line
              x1={safeX}
              x2={safeX}
              y1={pad.top}
              y2={pad.top + plotH}
              stroke="#d97706"
              strokeDasharray="2 3"
              strokeWidth="1"
              opacity="0.75"
            />
            <text
              x={Math.min(safeX + 4, width - 90)}
              y={pad.top - 6}
              className="fill-amber-600 dark:fill-amber-400 text-[9px] font-mono"
            >
              2% clip {formatUsd(safeClipUsd, true)}
            </text>
          </g>
        )}

        {positionUsd > 0 && (
          <g>
            <line
              x1={posX}
              x2={posX}
              y1={pad.top}
              y2={pad.top + plotH}
              stroke="currentColor"
              className="text-slate-900 dark:text-slate-200"
              strokeWidth="1.25"
            />
            <text
              x={Math.max(pad.left + 4, Math.min(posX - 4, width - pad.right - 4))}
              y={pad.top + 14}
              textAnchor={posX > width * 0.72 ? 'end' : 'start'}
              className="fill-slate-900 dark:fill-slate-100 text-[9px] font-mono font-semibold"
            >
              Your size {formatUsd(positionUsd, true)}
            </text>
          </g>
        )}

        <path
          d={singlePath}
          fill="none"
          stroke="#f43f5e"
          strokeWidth="1.75"
          strokeDasharray="4 3"
        />
        <path d={splitPath} fill="none" stroke="#14b8a6" strokeWidth="2.25" />

        {activePt && (
          <g>
            <line
              x1={xScale(activePt.sellUsd)}
              x2={xScale(activePt.sellUsd)}
              y1={pad.top}
              y2={pad.top + plotH}
              stroke="#64748b"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <circle
              cx={xScale(activePt.sellUsd)}
              cy={yScale(activePt.splitRouteImpactPct)}
              r="3.5"
              fill="#14b8a6"
            />
            <circle
              cx={xScale(activePt.sellUsd)}
              cy={yScale(activePt.singlePoolImpactPct)}
              r="3.5"
              fill="#f43f5e"
            />
          </g>
        )}

        {points.map((p, idx) => {
          const cx = xScale(p.sellUsd);
          const sliceW = plotW / points.length;
          return (
            <rect
              key={p.sellUsd}
              x={Math.max(pad.left, cx - sliceW / 2)}
              y={pad.top}
              width={sliceW}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(idx)}
            />
          );
        })}

        {xTicks.map((t, i) => (
          <text
            key={i}
            x={xScale(t)}
            y={height - 8}
            textAnchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}
            className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
          >
            {formatUsd(t, true)}
          </text>
        ))}
      </svg>
    </div>
  );
}
