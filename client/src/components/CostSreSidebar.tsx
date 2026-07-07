import React from 'react';
import { NODE_TYPES_MAP } from '../constants/nodeTypes';
import { ArchitectureCostReport, formatMoney } from '../constants/pricing';

interface CostSreSidebarProps {
  costReport: ArchitectureCostReport;
  dau: number;
  requestsPerUser: number;
  payloadSizeKB: number;
  onDauChange: (val: number) => void;
  onRequestsPerUserChange: (val: number) => void;
  onPayloadSizeKBChange: (val: number) => void;
}

const dottedRow = (key: React.Key, label: string, value: string, emphasized = false) =>
  React.createElement(
    'div',
    { key, className: 'flex items-baseline text-[10px] font-mono' },
    React.createElement(
      'span',
      { className: `truncate ${emphasized ? 'text-[#e5e5e5] font-semibold' : 'text-[#666666]'}` },
      label
    ),
    React.createElement('span', { className: 'flex-1 border-b border-dotted border-[#2a2a2a] mx-1.5 min-w-[8px]' }),
    React.createElement(
      'span',
      { className: `shrink-0 ${emphasized ? 'text-[#6366f1] font-semibold' : 'text-[#e5e5e5]'}` },
      value
    )
  );

export const CostSreSidebar: React.FC<CostSreSidebarProps> = ({
  costReport,
  dau,
  requestsPerUser,
  payloadSizeKB,
  onDauChange,
  onRequestsPerUserChange,
  onPayloadSizeKBChange,
}) => {
  const dailyRequests = dau * requestsPerUser;
  const avgRps = Math.round((dailyRequests / 86400) * 100) / 100;

  const dailyDataKB = dailyRequests * payloadSizeKB;
  const dailyDataGB = Math.round((dailyDataKB / (1024 * 1024)) * 100) / 100;

  const bandwidthMbps = Math.round(((dailyDataGB * 8192) / 86400) * 100) / 100;

  const monthlyStorageGB = Math.round((dailyDataGB * 0.1 * 30) * 100) / 100;

  return React.createElement(
    'div',
    { className: 'space-y-6 text-[#e5e5e5] font-sans select-none' },
    React.createElement(
      'div',
      { className: 'space-y-3' },
      React.createElement('h3', { className: 'text-[10px] font-bold text-[#666666] uppercase tracking-wider font-mono' }, 'Global Traffic Inputs'),
      React.createElement(
        'div',
        { className: 'space-y-1' },
        React.createElement('label', { className: 'block text-[10px] text-[#666666]' }, 'Daily Active Users (DAU)'),
        React.createElement('input', {
          type: 'number',
          value: dau,
          onChange: (e) => onDauChange(Math.max(1, parseInt(e.target.value) || 0)),
          className: 'w-full bg-[#161616] border border-[#2a2a2a] rounded px-2.5 py-1.5 text-xs text-[#e5e5e5] focus:outline-none focus:border-[#6366f1] font-mono'
        })
      ),
      React.createElement(
        'div',
        { className: 'space-y-1' },
        React.createElement('label', { className: 'block text-[10px] text-[#666666]' }, 'Avg Requests / User / Day'),
        React.createElement('input', {
          type: 'number',
          value: requestsPerUser,
          onChange: (e) => onRequestsPerUserChange(Math.max(1, parseInt(e.target.value) || 0)),
          className: 'w-full bg-[#161616] border border-[#2a2a2a] rounded px-2.5 py-1.5 text-xs text-[#e5e5e5] focus:outline-none focus:border-[#6366f1] font-mono'
        })
      ),
      React.createElement(
        'div',
        { className: 'space-y-1' },
        React.createElement('label', { className: 'block text-[10px] text-[#666666]' }, 'Avg Payload Size (KB)'),
        React.createElement('input', {
          type: 'number',
          value: payloadSizeKB,
          onChange: (e) => onPayloadSizeKBChange(Math.max(0.1, parseFloat(e.target.value) || 0)),
          className: 'w-full bg-[#161616] border border-[#2a2a2a] rounded px-2.5 py-1.5 text-xs text-[#e5e5e5] focus:outline-none focus:border-[#6366f1] font-mono'
        })
      )
    ),
    React.createElement('div', { className: 'w-full h-px bg-[#1f1f1f]' }),
    React.createElement(
      'div',
      { className: 'space-y-3.5' },
      React.createElement('h3', { className: 'text-[10px] font-bold text-[#666666] uppercase tracking-wider font-mono' }, 'Scale Sizing Metrics'),
      React.createElement(
        'div',
        { className: 'grid grid-cols-2 gap-3' },
        React.createElement(
          'div',
          { className: 'bg-[#161616]/40 border border-[#1f1f1f] p-2.5 rounded text-left' },
          React.createElement('div', { className: 'text-[9px] text-[#666666] uppercase font-mono' }, 'Avg RPS'),
          React.createElement('div', { className: 'text-sm font-semibold text-[#6366f1] mt-0.5 font-mono' }, avgRps)
        ),
        React.createElement(
          'div',
          { className: 'bg-[#161616]/40 border border-[#1f1f1f] p-2.5 rounded text-left' },
          React.createElement('div', { className: 'text-[9px] text-[#666666] uppercase font-mono' }, 'Bandwidth'),
          React.createElement('div', { className: 'text-sm font-semibold text-[#6366f1] mt-0.5 font-mono' }, `${bandwidthMbps} Mbps`)
        ),
        React.createElement(
          'div',
          { className: 'bg-[#161616]/40 border border-[#1f1f1f] p-2.5 rounded text-left' },
          React.createElement('div', { className: 'text-[9px] text-[#666666] uppercase font-mono' }, 'Data / Day'),
          React.createElement('div', { className: 'text-sm font-semibold text-[#e5e5e5] mt-0.5 font-mono' }, `${dailyDataGB} GB`)
        ),
        React.createElement(
          'div',
          { className: 'bg-[#161616]/40 border border-[#1f1f1f] p-2.5 rounded text-left' },
          React.createElement('div', { className: 'text-[9px] text-[#666666] uppercase font-mono' }, 'DB Storage/Mo'),
          React.createElement('div', { className: 'text-sm font-semibold text-[#22c55e] mt-0.5 font-mono' }, `+${monthlyStorageGB} GB`)
        )
      )
    ),
    React.createElement('div', { className: 'w-full h-px bg-[#1f1f1f]' }),

    // ----- Itemized cost breakdown -----
    React.createElement(
      'div',
      { className: 'space-y-4' },
      React.createElement('h3', { className: 'text-[10px] font-bold text-[#666666] uppercase tracking-wider font-mono' }, 'Cost Breakdown'),

      costReport.nodes.length === 0
        ? React.createElement(
            'div',
            { className: 'text-[10px] text-[#333333] font-mono text-center py-4' },
            'Add components to estimate costs.'
          )
        : costReport.nodes.map((node) =>
            React.createElement(
              'div',
              { key: node.nodeId, className: 'bg-[#161616]/40 border border-[#1f1f1f] rounded p-2.5 space-y-1.5' },
              React.createElement(
                'div',
                { className: 'flex items-center justify-between mb-1' },
                React.createElement(
                  'span',
                  { className: 'text-[11px] font-semibold text-[#e5e5e5] truncate' },
                  node.label
                ),
                React.createElement(
                  'span',
                  { className: 'text-[9px] font-mono uppercase text-[#444444] shrink-0 ml-2' },
                  NODE_TYPES_MAP[node.nodeType]?.label || node.nodeType
                )
              ),
              node.items.map((it, idx) => dottedRow(idx, it.label, formatMoney(it.cost))),
              dottedRow('total', `Total ${node.label}`, formatMoney(node.total), true)
            )
          ),

      costReport.network.length > 0 && React.createElement(
        'div',
        { className: 'bg-[#161616]/40 border border-[#1f1f1f] rounded p-2.5 space-y-1.5' },
        React.createElement(
          'div',
          { className: 'text-[11px] font-semibold text-[#e5e5e5] mb-1' },
          'Network'
        ),
        costReport.network.map((it, idx) => dottedRow(idx, it.label, formatMoney(it.cost))),
        dottedRow('total', 'Total Network', formatMoney(costReport.networkTotal), true)
      ),

      // Grand total
      costReport.nodes.length > 0 && React.createElement(
        'div',
        { className: 'bg-[#6366f1]/10 border border-[#6366f1]/30 rounded p-3 space-y-1.5' },
        React.createElement('div', { className: 'text-[10px] text-[#666666] uppercase font-mono mb-1' }, 'Grand Total'),
        costReport.categoryTotals.map((cat, idx) => dottedRow(idx, cat.label, formatMoney(cat.cost))),
        React.createElement(
          'div',
          { className: 'flex items-baseline justify-between pt-2 mt-1 border-t border-[#6366f1]/20' },
          React.createElement('span', { className: 'text-[10px] font-mono uppercase text-[#666666]' }, 'Est. Monthly Cost'),
          React.createElement('span', { className: 'text-xl font-bold text-[#6366f1] font-mono' }, formatMoney(costReport.grandTotal))
        )
      )
    )
  );
};

export default CostSreSidebar;
