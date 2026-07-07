import React, { useState } from 'react';
import { X, CaretDown, CaretRight } from 'phosphor-react';
import { SystemNode } from '../types';
import { CONFIG_SCHEMAS, FieldDef, SectionDef } from '../constants/configSchema';
import { calculateNodeCost, getNodeConfig, formatMoney } from '../constants/pricing';

interface ConfigInspectorProps {
  selectedNode: SystemNode | null;
  onUpdateNode: (id: string, updates: { label?: string; config?: any }) => void;
  onClose: () => void;
}

export const ConfigInspector: React.FC<ConfigInspectorProps> = (props) => {
  if (!props.selectedNode) return null;
  // Keyed remount so collapsed-section state resets when another node is selected
  return React.createElement(InspectorBody, { ...props, key: props.selectedNode.id });
};

const InspectorBody: React.FC<ConfigInspectorProps> = ({
  selectedNode,
  onUpdateNode,
  onClose
}) => {
  const { id, data } = selectedNode!;
  const { nodeType, label } = data;
  const cfg = getNodeConfig(selectedNode!);
  const sections = CONFIG_SCHEMAS[nodeType] || [];

  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    sections.forEach((s) => { initial[s.title] = !!s.defaultOpen; });
    return initial;
  });

  const nodeCost = calculateNodeCost(selectedNode!);

  const handleLabelChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onUpdateNode(id, { label: e.target.value });
  };

  const handleConfigChange = (key: string, value: any) => {
    onUpdateNode(id, { config: { ...cfg, [key]: value } });
  };

  const renderField = (field: FieldDef) => {
    if (field.showIf && !field.showIf(cfg)) return null;
    const val = cfg[field.key];

    let control: React.ReactNode;
    if (field.type === 'boolean') {
      control = React.createElement(
        'div',
        { className: 'flex items-center gap-2 mt-1' },
        React.createElement('input', {
          type: 'checkbox',
          checked: !!val,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => handleConfigChange(field.key, e.target.checked),
          className: 'w-4 h-4 bg-[#161616] border border-[#2a2a2a] rounded text-[#6366f1] focus:ring-0 focus:ring-offset-0 focus:outline-none'
        }),
        React.createElement('span', { className: 'text-xs text-[#e5e5e5] font-sans' }, 'Enabled')
      );
    } else if (field.type === 'select' && field.options) {
      const numeric = typeof field.options[0]?.value === 'number';
      control = React.createElement(
        'select',
        {
          value: val !== undefined && val !== null ? String(val) : '',
          onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
            handleConfigChange(field.key, numeric ? Number(e.target.value) : e.target.value),
          className: 'w-full bg-[#161616] border border-[#2a2a2a] rounded px-2.5 py-1.5 text-xs text-[#e5e5e5] focus:outline-none focus:border-[#6366f1] font-sans'
        },
        field.options.map((opt) =>
          React.createElement('option', { key: String(opt.value), value: String(opt.value) }, opt.label)
        )
      );
    } else {
      control = React.createElement('input', {
        type: field.type,
        value: val !== undefined ? val : '',
        min: field.min,
        max: field.max,
        step: field.step,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
          handleConfigChange(
            field.key,
            field.type === 'number' ? parseFloat(e.target.value) || 0 : e.target.value
          ),
        className: 'w-full bg-[#161616] border border-[#2a2a2a] rounded px-2.5 py-1.5 text-xs text-[#e5e5e5] focus:outline-none focus:border-[#6366f1] font-mono'
      });
    }

    return React.createElement(
      'div',
      { key: field.key, className: 'space-y-1.5' },
      React.createElement(
        'label',
        { className: 'block text-[10px] font-mono uppercase tracking-wider text-[#666666]' },
        field.label
      ),
      control
    );
  };

  const renderSection = (section: SectionDef) => {
    const isOpen = !!openSections[section.title];
    return React.createElement(
      'div',
      { key: section.title, className: 'border border-[#1f1f1f] rounded overflow-hidden' },
      React.createElement(
        'button',
        {
          onClick: () => setOpenSections((prev) => ({ ...prev, [section.title]: !prev[section.title] })),
          className: 'w-full flex items-center justify-between px-3 py-2 bg-[#161616]/60 hover:bg-[#161616] transition-colors'
        },
        React.createElement(
          'span',
          { className: 'text-[10px] font-bold uppercase tracking-wider text-[#999999] font-mono' },
          section.title
        ),
        isOpen
          ? React.createElement(CaretDown, { size: 12, className: 'text-[#666666]' })
          : React.createElement(CaretRight, { size: 12, className: 'text-[#666666]' })
      ),
      isOpen && React.createElement(
        'div',
        { className: 'p-3 space-y-4' },
        section.fields.map(renderField)
      )
    );
  };

  return React.createElement(
    'div',
    { className: 'w-[280px] bg-[#111111] border-l border-[#1f1f1f] flex flex-col h-full font-sans shrink-0 overflow-y-auto custom-scrollbar' },

    // Header
    React.createElement(
      'div',
      { className: 'flex items-center justify-between px-4 py-3 border-b border-[#1f1f1f] sticky top-0 bg-[#111111] z-[2]' },
      React.createElement(
        'div',
        null,
        React.createElement('h2', { className: 'text-xs font-semibold text-[#e5e5e5]' }, 'Configuration'),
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
      { className: 'p-4 space-y-4' },

      // Live monthly cost for this node
      nodeCost.items.length > 0 && React.createElement(
        'div',
        { className: 'flex items-center justify-between bg-[#6366f1]/10 border border-[#6366f1]/30 rounded px-3 py-2' },
        React.createElement('span', { className: 'text-[10px] font-mono uppercase tracking-wider text-[#666666]' }, 'Est. Monthly'),
        React.createElement('span', { className: 'text-sm font-bold font-mono text-[#6366f1]' }, formatMoney(nodeCost.total))
      ),

      // Node Label
      React.createElement(
        'div',
        { className: 'space-y-1.5' },
        React.createElement(
          'label',
          { className: 'block text-[10px] font-mono uppercase tracking-wider text-[#666666]' },
          'Display Name'
        ),
        React.createElement('input', {
          type: 'text',
          value: label,
          onChange: handleLabelChange,
          className: 'w-full bg-[#161616] border border-[#2a2a2a] rounded px-2.5 py-1.5 text-xs text-[#e5e5e5] focus:outline-none focus:border-[#6366f1] font-sans font-medium'
        })
      ),

      // Collapsible config sections
      React.createElement('div', { className: 'space-y-2' }, sections.map(renderSection)),

      // Per-node cost line items
      nodeCost.items.length > 0 && React.createElement(
        'div',
        { className: 'space-y-1.5 pt-2 border-t border-[#1f1f1f]' },
        React.createElement(
          'h3',
          { className: 'text-[10px] font-bold uppercase tracking-wider text-[#666666] font-mono' },
          'Cost Breakdown'
        ),
        nodeCost.items.map((it, idx) =>
          React.createElement(
            'div',
            { key: idx, className: 'flex items-baseline text-[10px] font-mono text-[#666666]' },
            React.createElement('span', { className: 'truncate' }, it.label),
            React.createElement('span', { className: 'flex-1 border-b border-dotted border-[#2a2a2a] mx-1.5 min-w-[8px]' }),
            React.createElement('span', { className: 'text-[#e5e5e5] shrink-0' }, formatMoney(it.cost))
          )
        )
      )
    )
  );
};

export default ConfigInspector;
