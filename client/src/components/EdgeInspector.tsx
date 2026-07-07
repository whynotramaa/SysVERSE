import React from 'react';
import { X } from 'phosphor-react';
import { SystemEdge, EdgeProtocol, EdgePattern } from '../types';
import { EdgeMetrics } from '../constants/pricing';

interface EdgeInspectorProps {
  selectedEdge: SystemEdge | null;
  metrics: EdgeMetrics | null;
  onUpdateEdge: (id: string, updates: { protocol?: EdgeProtocol | null; pattern?: EdgePattern | null; animated?: boolean }) => void;
  onClose: () => void;
}

export const EdgeInspector: React.FC<EdgeInspectorProps> = ({
  selectedEdge,
  metrics,
  onUpdateEdge,
  onClose
}) => {
  if (!selectedEdge) return null;

  const { id, data, source, target } = selectedEdge;
  const protocol = data?.protocol || null;
  const pattern = data?.pattern || null;
  const animated = !!data?.animated;

  const handleProtocolChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value === 'none' ? null : (e.target.value as EdgeProtocol);
    onUpdateEdge(id, { protocol: val });
  };

  const handlePatternChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value === 'none' ? null : (e.target.value as EdgePattern);
    onUpdateEdge(id, { pattern: val });
  };

  const handleAnimatedChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onUpdateEdge(id, { animated: e.target.checked });
  };

  return React.createElement(
    'div',
    { className: 'w-[260px] bg-[#111111] border-l border-[#1f1f1f] flex flex-col h-full font-sans shrink-0 overflow-y-auto' },
    React.createElement(
      'div',
      { className: 'flex items-center justify-between px-4 py-3 border-b border-[#1f1f1f]' },
      React.createElement(
        'div',
        null,
        React.createElement('h2', { className: 'text-xs font-semibold text-[#e5e5e5]' }, 'Connection Settings'),
        React.createElement('span', { className: 'text-[9px] font-mono text-[#666666]' }, id)
      ),
      React.createElement(
        'button',
        { onClick: onClose, className: 'text-[#666666] hover:text-[#e5e5e5] p-1 rounded hover:bg-[#161616] transition-colors' },
        React.createElement(X, { size: 14 })
      )
    ),
    React.createElement(
      'div',
      { className: 'p-4 space-y-5' },
      React.createElement(
        'div',
        { className: 'space-y-1 bg-[#161616] border border-[#1f1f1f] rounded p-2 text-[10px] font-mono text-[#666666]' },
        React.createElement('div', null, 'Source: ', React.createElement('span', { className: 'text-[#e5e5e5]' }, source)),
        React.createElement('div', null, 'Target: ', React.createElement('span', { className: 'text-[#e5e5e5]' }, target))
      ),
      React.createElement(
        'div',
        { className: 'space-y-1.5' },
        React.createElement(
          'label',
          { className: 'block text-[10px] font-mono uppercase tracking-wider text-[#666666]' },
          'Protocol'
        ),
        React.createElement(
          'select',
          {
            value: protocol || 'none',
            onChange: handleProtocolChange,
            className: 'w-full bg-[#161616] border border-[#2a2a2a] rounded px-2.5 py-1.5 text-xs text-[#e5e5e5] focus:outline-none focus:border-[#6366f1] font-sans'
          },
          React.createElement('option', { value: 'none' }, 'Not Specified'),
          React.createElement('option', { value: 'https' }, 'HTTPS (Secure REST)'),
          React.createElement('option', { value: 'http' }, 'HTTP (REST)'),
          React.createElement('option', { value: 'grpc' }, 'gRPC (Protobuf)'),
          React.createElement('option', { value: 'graphql' }, 'GraphQL'),
          React.createElement('option', { value: 'ws' }, 'WebSockets (ws)'),
          React.createElement('option', { value: 'tcp' }, 'TCP Socket'),
          React.createElement('option', { value: 'pub-sub' }, 'Message Bus (Pub/Sub)'),
          React.createElement('option', { value: 'amqp' }, 'AMQP (RabbitMQ)')
        )
      ),
      React.createElement(
        'div',
        { className: 'space-y-1.5' },
        React.createElement(
          'label',
          { className: 'block text-[10px] font-mono uppercase tracking-wider text-[#666666]' },
          'Communication Pattern'
        ),
        React.createElement(
          'select',
          {
            value: pattern || 'none',
            onChange: handlePatternChange,
            className: 'w-full bg-[#161616] border border-[#2a2a2a] rounded px-2.5 py-1.5 text-xs text-[#e5e5e5] focus:outline-none focus:border-[#6366f1] font-sans'
          },
          React.createElement('option', { value: 'none' }, 'Not Specified'),
          React.createElement('option', { value: 'sync' }, 'Synchronous (Request-Reply)'),
          React.createElement('option', { value: 'async' }, 'Asynchronous (Fire & Forget)'),
          React.createElement('option', { value: 'pub-sub' }, 'Publish / Subscribe'),
          React.createElement('option', { value: 'queue-push' }, 'Queue Push / Worker pull')
        )
      ),
      React.createElement(
        'div',
        { className: 'space-y-1.5' },
        React.createElement(
          'label',
          { className: 'block text-[10px] font-mono uppercase tracking-wider text-[#666666]' },
          'Edge Flow'
        ),
        React.createElement(
          'div',
          { className: 'flex items-center gap-2 mt-1' },
          React.createElement('input', {
            type: 'checkbox',
            checked: animated,
            onChange: handleAnimatedChange,
            className: 'w-4 h-4 bg-[#161616] border border-[#2a2a2a] rounded text-[#6366f1] focus:ring-0 focus:ring-offset-0 focus:outline-none'
          }),
          React.createElement('span', { className: 'text-xs text-[#e5e5e5] font-sans' }, 'Animate connection flow')
        )
      ),
      metrics && React.createElement(
        'div',
        { className: 'space-y-1.5 pt-3 border-t border-[#1f1f1f]' },
        React.createElement(
          'label',
          { className: 'block text-[10px] font-mono uppercase tracking-wider text-[#666666]' },
          'Estimated Traffic'
        ),
        React.createElement(
          'div',
          { className: 'grid grid-cols-2 gap-2' },
          [
            { label: 'Requests', value: `${metrics.rps} rps` },
            { label: 'Latency', value: `~${metrics.latencyMs} ms` },
            { label: 'Bandwidth', value: `${metrics.monthlyGB} GB/mo` },
            { label: 'Requests/Mo', value: `${metrics.monthlyRequestsM}M` },
          ].map((stat) =>
            React.createElement(
              'div',
              { key: stat.label, className: 'bg-[#161616]/40 border border-[#1f1f1f] p-2 rounded' },
              React.createElement('div', { className: 'text-[9px] text-[#666666] uppercase font-mono' }, stat.label),
              React.createElement('div', { className: 'text-[11px] font-semibold text-[#6366f1] mt-0.5 font-mono' }, stat.value)
            )
          )
        ),
        React.createElement(
          'p',
          { className: 'text-[9px] text-[#444444] font-mono leading-relaxed' },
          'Derived from upstream traffic flow. Feeds the Network line in the cost estimate.'
        )
      )
    )
  );
};

export default EdgeInspector;
