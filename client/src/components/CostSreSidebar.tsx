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

const dottedRow = (key: React.Key, label: string, value: string, emphasized = false) => (
  <div key={key} className="flex items-baseline font-mono text-[10px]">
    <span className={`truncate ${emphasized ? 'text-ink font-semibold' : 'text-muted'}`}>
      {label}
    </span>
    <span className="flex-1 border-b border-dotted border-ink/25 mx-1.5 min-w-[8px]" />
    <span className={`shrink-0 ${emphasized ? 'text-accent font-semibold' : 'text-ink'}`}>
      {value}
    </span>
  </div>
);

const TrafficInput: React.FC<{
  label: string;
  value: number;
  onChange: (v: number) => void;
  step?: number;
}> = ({ label, value, onChange, step }) => (
  <div className="group space-y-1.5">
    <label className="block font-mono text-[9px] uppercase tracking-[0.16em] text-muted transition-colors group-focus-within:text-accent">
      {label}
    </label>
    <input
      type="number"
      value={value}
      step={step}
      onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
      className="w-full bg-card border-2 border-ink/10 rounded-lg px-3 py-2 font-mono text-xs text-ink transition-all duration-200 focus:outline-none focus:border-ink focus:shadow-press-xs"
    />
  </div>
);

const StatTile: React.FC<{ label: string; value: string; accent?: boolean }> = ({
  label,
  value,
  accent = false,
}) => (
  <div className="bg-card border-2 border-ink/10 rounded-xl p-3 transition-all duration-200 ease-out-expo hover:border-ink hover:shadow-press-xs hover:-translate-y-0.5 cursor-default">
    <div className="font-mono text-[9px] text-muted uppercase tracking-[0.14em]">{label}</div>
    <div className={`font-mono text-sm font-semibold mt-1 ${accent ? 'text-accent' : 'text-ink'}`}>
      {value}
    </div>
  </div>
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

  const monthlyStorageGB = Math.round(dailyDataGB * 0.1 * 30 * 100) / 100;

  return (
    <div className="space-y-7 text-ink select-none">
      {/* Traffic inputs */}
      <div className="space-y-3">
        <h3 className="flex items-baseline gap-2 px-1">
          <span className="font-display text-sm text-accent">a.</span>
          <span className="font-mono text-[10px] font-medium text-muted uppercase tracking-[0.18em]">
            Traffic inputs
          </span>
        </h3>
        <TrafficInput
          label="Daily active users"
          value={dau}
          onChange={(v) => onDauChange(Math.max(1, Math.round(v)))}
        />
        <TrafficInput
          label="Requests / user / day"
          value={requestsPerUser}
          onChange={(v) => onRequestsPerUserChange(Math.max(1, Math.round(v)))}
        />
        <TrafficInput
          label="Avg payload (KB)"
          value={payloadSizeKB}
          step={0.5}
          onChange={(v) => onPayloadSizeKBChange(Math.max(0.1, v))}
        />
      </div>

      <div className="w-full h-px bg-line" />

      {/* Derived metrics */}
      <div className="space-y-3">
        <h3 className="flex items-baseline gap-2 px-1">
          <span className="font-display text-sm text-accent">b.</span>
          <span className="font-mono text-[10px] font-medium text-muted uppercase tracking-[0.18em]">
            Scale sizing
          </span>
        </h3>
        <div className="grid grid-cols-2 gap-2.5">
          <StatTile label="Avg RPS" value={String(avgRps)} accent />
          <StatTile label="Bandwidth" value={`${bandwidthMbps} Mbps`} accent />
          <StatTile label="Data / day" value={`${dailyDataGB} GB`} />
          <StatTile label="Storage / mo" value={`+${monthlyStorageGB} GB`} />
        </div>
      </div>

      <div className="w-full h-px bg-line" />

      {/* Itemized costs */}
      <div className="space-y-3">
        <h3 className="flex items-baseline gap-2 px-1">
          <span className="font-display text-sm text-accent">c.</span>
          <span className="font-mono text-[10px] font-medium text-muted uppercase tracking-[0.18em]">
            The bill
          </span>
        </h3>

        {costReport.nodes.length === 0 ? (
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-faint text-center py-6 leading-relaxed">
            Add components
            <br />
            to estimate costs
          </p>
        ) : (
          <div className="space-y-2.5">
            {costReport.nodes.map((node) => (
              <div
                key={node.nodeId}
                className="bg-card border-2 border-ink/10 rounded-xl p-3 space-y-1.5 transition-colors duration-200 hover:border-ink/30"
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-bold text-ink truncate">{node.label}</span>
                  <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-faint shrink-0 ml-2">
                    {NODE_TYPES_MAP[node.nodeType]?.label || node.nodeType}
                  </span>
                </div>
                {node.items.map((it, idx) => dottedRow(idx, it.label, formatMoney(it.cost)))}
                {dottedRow('total', 'Subtotal', formatMoney(node.total), true)}
              </div>
            ))}

            {costReport.network.length > 0 && (
              <div className="bg-card border-2 border-ink/10 rounded-xl p-3 space-y-1.5 transition-colors duration-200 hover:border-ink/30">
                <div className="text-[11px] font-bold text-ink mb-1">Network</div>
                {costReport.network.map((it, idx) => dottedRow(idx, it.label, formatMoney(it.cost)))}
                {dottedRow('total', 'Subtotal', formatMoney(costReport.networkTotal), true)}
              </div>
            )}

            {/* Grand total — the receipt */}
            <div className="bg-ink text-paper rounded-xl p-4 space-y-1.5 shadow-press-accent-sm">
              <div className="font-mono text-[9px] text-paper/50 uppercase tracking-[0.18em] mb-2">
                Grand total
              </div>
              {costReport.categoryTotals.map((cat, idx) => (
                <div key={idx} className="flex items-baseline font-mono text-[10px]">
                  <span className="truncate text-paper/60">{cat.label}</span>
                  <span className="flex-1 border-b border-dotted border-paper/25 mx-1.5 min-w-[8px]" />
                  <span className="shrink-0 text-paper">{formatMoney(cat.cost)}</span>
                </div>
              ))}
              <div className="flex items-baseline justify-between pt-2.5 mt-1.5 border-t border-paper/15">
                <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-paper/50">
                  Est. monthly
                </span>
                <span className="font-display text-2xl text-accent">
                  {formatMoney(costReport.grandTotal)}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default CostSreSidebar;
