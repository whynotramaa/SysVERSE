'use client';
import { NODE_KINDS, type NodeKind } from '@syssim/schema';
import { Tooltip, TooltipContent, TooltipTrigger } from '@kitionstage/tessera/ui';
import { SquareDashedIcon, Grid2x2Icon } from '@kitionstage/tessera/icons/react';
import { KIND_META, PALETTE_GROUPS } from '@/lib/client/nodeMeta';

export function Palette({ allowed, onAdd, onAddGroup, disabled }: { allowed?: NodeKind[]; onAdd: (k: NodeKind) => void; onAddGroup: (k: 'region' | 'az') => void; disabled?: boolean }) {
  const kinds = NODE_KINDS.filter((k) => !allowed || allowed.includes(k));
  return (
    <aside className="ss-palette" aria-label="Components">
      {PALETTE_GROUPS.map((g) => {
        const ks = kinds.filter((k) => KIND_META[k].group === g);
        if (!ks.length) return null;
        return (
          <div key={g} className="ss-palette-group" role="group" aria-label={g}>
            {ks.map((k) => (
              <PaletteItem key={k} kind={k} disabled={disabled} onAdd={onAdd} />
            ))}
          </div>
        );
      })}
      <div className="ss-palette-group" role="group" aria-label="Placement">
        {(['region', 'az'] as const).map((g) => (
          <button
            key={g}
            className="ss-palette-item"
            disabled={disabled}
            draggable={!disabled}
            onDragStart={(e) => {
              e.dataTransfer.setData('application/x-syssim-group', `${g}:us-east`);
              e.dataTransfer.effectAllowed = 'copy';
            }}
            onClick={() => onAddGroup(g)}
            data-testid={`palette-${g}`}
            aria-label={g === 'region' ? 'Add a region box' : 'Add an availability zone box'}
            title={g === 'region' ? 'Region box: nodes inside fail with the region' : 'AZ box: nodes inside fail with the zone'}
          >
            <span className="ss-palette-icon">
              {g === 'region' ? <Grid2x2Icon size={14} /> : <SquareDashedIcon size={14} />}
            </span>
            <span className="ss-palette-label">{g === 'region' ? 'Region box' : 'AZ box'}</span>
          </button>
        ))}
      </div>
    </aside>
  );
}

function PaletteItem({ kind, onAdd, disabled }: { kind: NodeKind; onAdd: (k: NodeKind) => void; disabled?: boolean }) {
  const m = KIND_META[kind];
  const Icon = m.icon;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          className="ss-palette-item"
          disabled={disabled}
          draggable={!disabled}
          onDragStart={(e) => {
            e.dataTransfer.setData('application/x-syssim-kind', kind);
            e.dataTransfer.effectAllowed = 'copy';
          }}
          onClick={() => onAdd(kind)}
          data-testid={`palette-${kind}`}
          aria-label={`Add ${m.label}`}
        >
          <span className="ss-palette-icon">
            <Icon size={14} />
          </span>
          <span className="ss-palette-label">{m.label}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">
        <strong>{m.label}</strong>
        <div style={{ maxWidth: 240, marginTop: 2 }}>{m.blurb}</div>
      </TooltipContent>
    </Tooltip>
  );
}
