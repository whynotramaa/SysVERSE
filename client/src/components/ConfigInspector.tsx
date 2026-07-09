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

const LABEL_CLASS =
  'block font-mono text-[9px] uppercase tracking-[0.16em] text-muted transition-colors group-focus-within:text-accent';
const INPUT_CLASS =
  'w-full bg-card border-2 border-ink/10 rounded-lg px-3 py-2 text-xs text-ink transition-all duration-200 focus:outline-none focus:border-ink focus:shadow-press-xs';

/** Styled toggle switch used for boolean fields. */
const Toggle: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string }> = ({
  checked,
  onChange,
  label,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="flex items-center gap-2.5 mt-1 group/toggle"
  >
    <span
      className={`relative inline-flex w-9 h-5 rounded-full border-2 transition-colors duration-200 ${
        checked ? 'bg-accent border-ink' : 'bg-paper border-ink/25'
      }`}
    >
      <span
        className={`absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full transition-all duration-200 ease-out-expo ${
          checked ? 'left-[18px] bg-paper' : 'left-[3px] bg-ink/40'
        }`}
      />
    </span>
    <span className="text-xs font-medium text-ink">{label}</span>
  </button>
);

export const ConfigInspector: React.FC<ConfigInspectorProps> = (props) => {
  if (!props.selectedNode) return null;
  // Keyed remount so collapsed-section state resets when another node is selected
  return <InspectorBody {...props} key={props.selectedNode.id} />;
};

const InspectorBody: React.FC<ConfigInspectorProps> = ({ selectedNode, onUpdateNode, onClose }) => {
  const { id, data } = selectedNode!;
  const { nodeType, label } = data;
  const cfg = getNodeConfig(selectedNode!);
  const sections = CONFIG_SCHEMAS[nodeType] || [];

  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    sections.forEach((s) => {
      initial[s.title] = !!s.defaultOpen;
    });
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
      control = (
        <Toggle checked={!!val} onChange={(v) => handleConfigChange(field.key, v)} label="Enabled" />
      );
    } else if (field.type === 'select' && field.options) {
      const numeric = typeof field.options[0]?.value === 'number';
      control = (
        <select
          value={val !== undefined && val !== null ? String(val) : ''}
          onChange={(e) =>
            handleConfigChange(field.key, numeric ? Number(e.target.value) : e.target.value)
          }
          className={INPUT_CLASS}
        >
          {field.options.map((opt) => (
            <option key={String(opt.value)} value={String(opt.value)}>
              {opt.label}
            </option>
          ))}
        </select>
      );
    } else {
      control = (
        <input
          type={field.type}
          value={val !== undefined ? val : ''}
          min={field.min}
          max={field.max}
          step={field.step}
          onChange={(e) =>
            handleConfigChange(
              field.key,
              field.type === 'number' ? parseFloat(e.target.value) || 0 : e.target.value
            )
          }
          className={`${INPUT_CLASS} font-mono`}
        />
      );
    }

    return (
      <div key={field.key} className="group space-y-1.5">
        <label className={LABEL_CLASS}>{field.label}</label>
        {control}
      </div>
    );
  };

  const renderSection = (section: SectionDef) => {
    const isOpen = !!openSections[section.title];
    return (
      <div
        key={section.title}
        className={`border-2 rounded-xl overflow-hidden transition-colors duration-200 ${
          isOpen ? 'border-ink/25 bg-card' : 'border-ink/10 bg-card/50'
        }`}
      >
        <button
          onClick={() =>
            setOpenSections((prev) => ({ ...prev, [section.title]: !prev[section.title] }))
          }
          className="w-full flex items-center justify-between px-3.5 py-2.5 hover:bg-paper/70 transition-colors"
        >
          <span className="font-mono text-[9px] font-medium uppercase tracking-[0.18em] text-ink-soft">
            {section.title}
          </span>
          <span
            className={`text-muted transition-transform duration-300 ease-out-expo ${
              isOpen ? 'rotate-0' : ''
            }`}
          >
            {isOpen ? <CaretDown size={12} /> : <CaretRight size={12} />}
          </span>
        </button>
        {isOpen && <div className="p-3.5 pt-1 space-y-4 animate-fade-up">{section.fields.map(renderField)}</div>}
      </div>
    );
  };

  return (
    <div className="w-[292px] bg-panel border-l-2 border-ink/10 flex flex-col h-full shrink-0 overflow-y-auto custom-scrollbar animate-fade-up">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b-2 border-ink/10 sticky top-0 bg-panel z-[2]">
        <div>
          <h2 className="font-display text-lg text-ink leading-none">Configuration</h2>
          <span className="font-mono text-[9px] text-muted tracking-wide">{id}</span>
        </div>
        <button
          onClick={onClose}
          className="text-muted hover:text-ink p-1.5 rounded-lg border-2 border-transparent hover:border-ink/15 hover:bg-card transition-all duration-200"
          title="Close inspector"
        >
          <X size={14} weight="bold" />
        </button>
      </div>

      <div className="p-5 space-y-5">
        {/* Live monthly cost */}
        {nodeCost.items.length > 0 && (
          <div className="flex items-center justify-between bg-ink text-paper rounded-xl px-4 py-3 shadow-press-accent-sm">
            <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-paper/50">
              Est. monthly
            </span>
            <span className="font-display text-xl text-accent">{formatMoney(nodeCost.total)}</span>
          </div>
        )}

        {/* Node label */}
        <div className="group space-y-1.5">
          <label className={LABEL_CLASS}>Display name</label>
          <input
            type="text"
            value={label}
            onChange={handleLabelChange}
            className={`${INPUT_CLASS} font-semibold`}
          />
        </div>

        {/* Collapsible sections */}
        <div className="space-y-2.5">{sections.map(renderSection)}</div>

        {/* Cost line items */}
        {nodeCost.items.length > 0 && (
          <div className="space-y-2 pt-3 border-t border-line">
            <h3 className="font-mono text-[9px] font-medium uppercase tracking-[0.18em] text-muted">
              Cost breakdown
            </h3>
            {nodeCost.items.map((it, idx) => (
              <div key={idx} className="flex items-baseline font-mono text-[10px] text-muted">
                <span className="truncate">{it.label}</span>
                <span className="flex-1 border-b border-dotted border-ink/25 mx-1.5 min-w-[8px]" />
                <span className="text-ink shrink-0">{formatMoney(it.cost)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default ConfigInspector;
