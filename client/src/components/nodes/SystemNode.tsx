import React from 'react';
import { Handle, Position, NodeProps } from 'reactflow';
import { NODE_TYPES_MAP } from '../../constants/nodeTypes';
import { SystemNodeData } from '../../types';

const HANDLE_CLASS =
  '!w-2.5 !h-2.5 !bg-accent !border-2 !border-paper opacity-0 group-hover:opacity-100 transition-opacity duration-150';

export const SystemNode: React.FC<NodeProps<SystemNodeData>> = ({ id, data, selected }) => {
  const definition = NODE_TYPES_MAP[data.nodeType];
  const IconComponent = definition ? definition.icon : null;

  return (
    <div
      className={`group relative flex flex-col items-center justify-center bg-card rounded-xl px-4 py-3.5 min-w-[132px] text-center border-2 transition-all duration-200 ease-out-expo cursor-grab active:cursor-grabbing ${
        selected
          ? 'border-accent shadow-press-sm -translate-y-0.5'
          : 'border-ink/70 hover:border-ink hover:shadow-press-xs hover:-translate-y-0.5'
      }`}
    >
      <Handle type="target" position={Position.Top} id="top-target" className={HANDLE_CLASS} />
      <Handle type="source" position={Position.Bottom} id="bottom-source" className={HANDLE_CLASS} />
      <Handle type="target" position={Position.Left} id="left-target" className={HANDLE_CLASS} />
      <Handle type="source" position={Position.Right} id="right-source" className={HANDLE_CLASS} />

      {/* Icon chip */}
      {IconComponent && (
        <div
          className={`mb-2 p-2 rounded-lg border transition-colors duration-200 ${
            selected
              ? 'bg-accent text-paper border-accent'
              : 'bg-paper text-ink border-line group-hover:bg-ink group-hover:text-paper group-hover:border-ink'
          }`}
        >
          <IconComponent size={22} />
        </div>
      )}

      <div className="text-xs font-bold text-ink truncate max-w-[110px]">{data.label || id}</div>

      <div className="font-mono text-[8px] text-muted uppercase tracking-[0.16em] mt-1">
        {definition?.label || data.nodeType}
      </div>

      <div className="font-mono text-[8px] text-faint mt-0.5">{id}</div>

      {/* Selected corner tick */}
      {selected && (
        <span className="absolute -top-1.5 -right-1.5 w-3 h-3 bg-accent border-2 border-paper rounded-full" />
      )}
    </div>
  );
};

export default SystemNode;
