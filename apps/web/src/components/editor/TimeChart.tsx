'use client';
import { memo, useMemo, useRef } from 'react';
import type { TimelineEvent } from '@syssim/schema';
import { fmt } from '@/lib/client/nodeMeta';

export interface Series {
  label: string;
  values: number[];
  color: string;
  fill?: boolean;
  dashed?: boolean;
}

interface Props {
  title: string;
  xs: number[];
  series: Series[];
  t: number;
  onSeek: (i: number) => void;
  yFmt: (v: number) => string;
  threshold?: { value: number; label: string };
  events?: TimelineEvent[];
  min?: number;
  max?: number;
  height?: number;
  testId?: string;
}

const W = 600;

/** Time series with a playhead, SLO line and event marks. Click or drag to seek. */
export const TimeChart = memo(function TimeChart({ title, xs, series, t, onSeek, yFmt, threshold, events = [], min, max: maxIn, height = 96, testId }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const H = height;
  const { max, lo, paths } = useMemo(() => {
    let mx = maxIn ?? 0;
    const mn = min ?? 0;
    if (maxIn === undefined) for (const s of series) for (const v of s.values) if (Number.isFinite(v) && v > mx) mx = v;
    if (threshold && maxIn === undefined) mx = Math.max(mx, threshold.value * 1.15);
    if (mx <= mn) mx = mn + 1;
    const n = xs.length;
    const step = Math.max(1, Math.floor(n / 600));
    const sx = (i: number) => (i / Math.max(1, n - 1)) * W;
    const sy = (v: number) => H - 2 - ((Math.min(mx, Math.max(mn, Number.isFinite(v) ? v : mx)) - mn) / (mx - mn)) * (H - 6);
    const paths = series.map((s) => {
      let d = '';
      for (let i = 0; i < n; i += step) d += (i === 0 ? 'M' : 'L') + sx(i).toFixed(1) + ',' + sy(s.values[i]).toFixed(1);
      const area = s.fill ? d + `L${W},${H}L0,${H}Z` : null;
      return { d, area };
    });
    return { max: mx, lo: mn, paths, sy };
  }, [series, xs.length, H, maxIn, min, threshold]);
  const sy = (v: number) => H - 2 - ((Math.min(max, Math.max(lo, v)) - lo) / (max - lo)) * (H - 6);
  const n = xs.length;
  const px = (i: number) => (i / Math.max(1, n - 1)) * 100;

  const seekFrom = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    onSeek(Math.round(f * (n - 1)));
  };
  const cur = series.map((s) => s.values[t]);

  return (
    <figure className="ss-chart" data-testid={testId}>
      <figcaption className="ss-chart-head">
        <span className="ss-chart-title">{title}</span>
        <span className="ss-chart-legend">
          {series.map((s, i) => (
            <span key={s.label} className="ss-num">
              <i style={{ background: s.color, opacity: s.dashed ? 0.6 : 1 }} />
              {s.label} {Number.isFinite(cur[i]) ? yFmt(cur[i]) : '-'}
            </span>
          ))}
        </span>
      </figcaption>
      <div className="ss-chart-body">
        <svg
          ref={ref}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          width="100%"
          height={H}
          role="img"
          aria-label={`${title}. Now ${series.map((s, i) => `${s.label} ${yFmt(cur[i])}`).join(', ')}. Click to move the playhead.`}
          onPointerDown={(e) => {
            (e.target as Element).setPointerCapture?.(e.pointerId);
            seekFrom(e.clientX);
          }}
          onPointerMove={(e) => e.buttons === 1 && seekFrom(e.clientX)}
        >
          <line x1={0} x2={W} y1={H - 1} y2={H - 1} stroke="var(--kit-border)" vectorEffect="non-scaling-stroke" />
          {threshold && <line x1={0} x2={W} y1={sy(threshold.value)} y2={sy(threshold.value)} stroke="var(--ss-bad)" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" opacity={0.8} />}
          {events.map((e, i) => {
            const i0 = xs.findIndex((x) => x >= e.t);
            if (i0 < 0) return null;
            const i1 = e.endT !== undefined ? xs.findIndex((x) => x >= e.endT!) : -1;
            const x0 = (i0 / Math.max(1, n - 1)) * W;
            const x1 = i1 > i0 ? (i1 / Math.max(1, n - 1)) * W : x0;
            return e.kind === 'chaos' ? (
              <rect key={i} x={x0} width={Math.max(1, x1 - x0)} y={0} height={H} fill="var(--ss-bad)" opacity={0.07} />
            ) : (
              <line key={i} x1={x0} x2={x0} y1={0} y2={H} stroke={e.kind === 'failover' || e.kind === 'breaker' ? 'var(--ss-warn)' : 'var(--kit-text-muted)'} strokeDasharray="2 3" vectorEffect="non-scaling-stroke" opacity={0.6} />
            );
          })}
          {paths.map((p, i) => (
            <g key={i}>
              {p.area && <path d={p.area} fill={series[i].color} opacity={0.12} />}
              <path d={p.d} fill="none" stroke={series[i].color} strokeWidth={1.6} strokeDasharray={series[i].dashed ? '4 3' : undefined} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
            </g>
          ))}
        </svg>
        <div className="ss-chart-playhead" style={{ left: `${px(t)}%` }} />
        <span className="ss-chart-max ss-num">{yFmt(max)}</span>
        {threshold && (
          <span className="ss-chart-th ss-num" style={{ top: `${(sy(threshold.value) / H) * 100}%` }}>
            {threshold.label}
          </span>
        )}
      </div>
      <div className="ss-chart-x ss-num">
        <span>0:00</span>
        <span>{fmt.t(xs[n - 1] ?? 0)}</span>
      </div>
    </figure>
  );
});
