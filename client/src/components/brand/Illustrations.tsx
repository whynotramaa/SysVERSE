import React from 'react';

/**
 * Hand-drafted schematic illustrations — the illustrative half of the
 * brand language. All strokes use currentColor so the same drawing works
 * on paper (ink) and on ink (paper). Accent is MongoDB green.
 */

const MONO = 'Geist Mono, ui-monospace, monospace';

interface SchematicBoxProps {
  x: number;
  y: number;
  w?: number;
  h?: number;
  label: string;
  sub?: string;
  accent?: boolean;
  delay?: number;
}

const SchematicBox: React.FC<SchematicBoxProps> = ({
  x,
  y,
  w = 150,
  h = 72,
  label,
  sub,
  accent = false,
  delay = 0,
}) => (
  <g>
    {accent && (
      <rect x={x + 6} y={y + 6} width={w} height={h} rx={10} fill="#13AA52" opacity={0.9} />
    )}
    <rect
      x={x}
      y={y}
      width={w}
      height={h}
      rx={10}
      fill={accent ? '#F4F1E8' : 'transparent'}
      stroke={accent ? '#13AA52' : 'currentColor'}
      strokeWidth={accent ? 2.5 : 2}
      className="draw-path"
      style={{ ['--draw-delay' as string]: `${delay}ms` }}
    />
    <text
      x={x + w / 2}
      y={sub ? y + h / 2 - 2 : y + h / 2 + 4}
      textAnchor="middle"
      fontFamily={MONO}
      fontSize="12"
      fontWeight="500"
      letterSpacing="2"
      fill={accent ? '#171512' : 'currentColor'}
    >
      {label}
    </text>
    {sub && (
      <text
        x={x + w / 2}
        y={y + h / 2 + 16}
        textAnchor="middle"
        fontFamily={MONO}
        fontSize="9"
        letterSpacing="1.5"
        fill={accent ? '#13AA52' : 'currentColor'}
        opacity={accent ? 1 : 0.45}
      >
        {sub}
      </text>
    )}
  </g>
);

const Wire: React.FC<{ d: string; delay?: number; dashed?: boolean }> = ({
  d,
  delay = 0,
  dashed = false,
}) => (
  <path
    d={d}
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeDasharray={dashed ? '5 6' : undefined}
    className={dashed ? undefined : 'draw-path'}
    style={{ ['--draw-delay' as string]: `${delay}ms` }}
    opacity={dashed ? 0.5 : 0.85}
  />
);

const PulseDot: React.FC<{ cx: number; cy: number }> = ({ cx, cy }) => (
  <circle cx={cx} cy={cy} r={4} fill="#13AA52" />
);

/** The main system schematic: client → LB / queue → services + stores. */
export const HeroSchematic: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 660 480"
    fill="none"
    className={className}
    role="img"
    aria-label="Schematic of a distributed system: client, load balancer, queue, service, database and cache"
  >
    {/* faint blueprint crosshairs */}
    <g opacity={0.18} stroke="currentColor" strokeWidth={1}>
      <path d="M330 0v480" strokeDasharray="2 8" />
      <path d="M0 240h660" strokeDasharray="2 8" />
    </g>

    {/* wires */}
    <Wire d="M180 240 C 220 240, 215 116, 255 116" delay={300} />
    <Wire d="M180 240 C 220 240, 215 366, 255 366" delay={450} />
    <Wire d="M405 116 L 475 116" delay={650} />
    <Wire d="M405 116 C 442 116, 440 241, 478 241" delay={800} />
    <Wire d="M405 366 L 475 366" delay={950} />
    <Wire d="M550 152 L 550 205" delay={1100} dashed />

    {/* boxes */}
    <SchematicBox x={30} y={204} label="CLIENT" sub="HTTPS" delay={0} />
    <SchematicBox x={255} y={80} label="BALANCER" sub="L7 · ROUND ROBIN" delay={250} />
    <SchematicBox x={255} y={330} label="QUEUE" sub="PUB / SUB" delay={400} />
    <SchematicBox x={475} y={80} label="SVC—A" sub="2 VCPU · AUTOSCALE" accent delay={600} />
    <SchematicBox x={478} y={205} w={147} label="DATABASE" sub="POSTGRES" delay={750} />
    <SchematicBox x={475} y={330} label="WORKER" sub="60 JOBS/MIN" delay={900} />

    {/* request nodes */}
    <PulseDot cx={180} cy={240} />
    <PulseDot cx={255} cy={116} />
    <PulseDot cx={475} cy={116} />
    <PulseDot cx={475} cy={366} />

    {/* margin annotations */}
    <text x={30} y={44} fontFamily={MONO} fontSize="10" letterSpacing="3" fill="currentColor" opacity={0.5}>
      FIG. 01 — REQUEST PATH
    </text>
    <text x={30} y={462} fontFamily={MONO} fontSize="10" letterSpacing="3" fill="currentColor" opacity={0.5}>
      SCALE 1:1 · DRAFTED IN SYSVERSE
    </text>
  </svg>
);

/** Small dashed sketch used on the empty canvas state. */
export const EmptySketch: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 260 170" fill="none" className={className} aria-hidden>
    <rect
      x={20}
      y={30}
      width={100}
      height={54}
      rx={10}
      stroke="currentColor"
      strokeWidth={2}
      strokeDasharray="6 6"
      opacity={0.5}
    />
    <text
      x={70}
      y={61}
      textAnchor="middle"
      fontFamily={MONO}
      fontSize="11"
      letterSpacing="2"
      fill="currentColor"
      opacity={0.55}
    >
      NODE
    </text>
    <path
      d="M120 57 C 155 57, 150 118, 185 118"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeDasharray="5 6"
      opacity={0.5}
    />
    <circle cx={185} cy={118} r={4} fill="#13AA52" />
    {/* cursor */}
    <path
      d="M196 108 l16 38 5 -15 15 -5 z"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinejoin="round"
      opacity={0.85}
    />
  </svg>
);

export default HeroSchematic;
