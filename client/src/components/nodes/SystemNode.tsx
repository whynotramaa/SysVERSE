import React from 'react';
import { Handle, Position, NodeProps } from 'reactflow';
import { NODE_TYPES_MAP } from '../../constants/nodeTypes';
import { SystemNodeData } from '../../types';

export const SystemNode: React.FC<NodeProps<SystemNodeData>> = ({ id, data, selected }) => {
  const definition = NODE_TYPES_MAP[data.nodeType];
  const IconComponent = definition ? definition.icon : null;

  return React.createElement(
    'div',
    {
      className: `group relative flex flex-col items-center justify-center bg-[#161616] rounded-lg p-3 min-w-[120px] text-center border transition-all duration-200 cursor-grab active:cursor-grabbing ${
        selected
          ? 'border-[#6366f1] shadow-[0_0_0_2px_rgba(99,102,241,0.2)]'
          : 'border-[#2a2a2a] hover:border-[#3a3a3a]'
      }`
    },
    // Top Target Handle
    React.createElement(Handle, {
      type: 'target',
      position: Position.Top,
      id: 'top-target',
      className: 'w-2 h-2 !bg-[#6366f1] !border-[#0a0a0a] opacity-0 group-hover:opacity-100 transition-opacity duration-150'
    }),
    
    // Bottom Source Handle
    React.createElement(Handle, {
      type: 'source',
      position: Position.Bottom,
      id: 'bottom-source',
      className: 'w-2 h-2 !bg-[#6366f1] !border-[#0a0a0a] opacity-0 group-hover:opacity-100 transition-opacity duration-150'
    }),

    // Left Target Handle
    React.createElement(Handle, {
      type: 'target',
      position: Position.Left,
      id: 'left-target',
      className: 'w-2 h-2 !bg-[#6366f1] !border-[#0a0a0a] opacity-0 group-hover:opacity-100 transition-opacity duration-150'
    }),

    // Right Source Handle
    React.createElement(Handle, {
      type: 'source',
      position: Position.Right,
      id: 'right-source',
      className: 'w-2 h-2 !bg-[#6366f1] !border-[#0a0a0a] opacity-0 group-hover:opacity-100 transition-opacity duration-150'
    }),

    // Icon Container
    IconComponent && React.createElement(
      'div',
      { className: 'text-[#6366f1] mb-2 p-1.5 bg-[#111111] rounded-md border border-[#1f1f1f]' },
      React.createElement(IconComponent, { size: 24 })
    ),

    // Node Name/Label
    React.createElement(
      'div',
      { className: 'text-xs font-semibold text-[#e5e5e5] truncate max-w-[100px]' },
      data.label || id
    ),

    // Node Type (muted)
    React.createElement(
      'div',
      { className: 'text-[9px] text-[#666666] uppercase tracking-wider font-mono mt-0.5' },
      definition?.label || data.nodeType
    ),

    // Monospace Instance ID
    React.createElement(
      'div',
      { className: 'text-[9px] text-[#444444] font-mono mt-1' },
      id
    )
  );
};

export default SystemNode;
