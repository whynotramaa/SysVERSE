import React from 'react';
import { X, ArrowRight } from 'phosphor-react';
import { SystemEdge, EdgeProtocol, EdgePattern } from '../types';
import { EdgeMetrics } from '../constants/pricing';

interface EdgeInspectorProps {
  selectedEdge: SystemEdge | null;
  metrics: EdgeMetrics | null;
  onUpdateEdge: (
    id: string,
    updates: { protocol?: EdgeProtocol | null; pattern?: EdgePattern | null; animated?: boolean }
  ) => void;
  onClose: () => void;
}

const LABEL_CLASS =
  'block font-mono text-[9px] uppercase tracking-[0.16em] text-muted transition-colors group-focus-within:text-accent';
const SELECT_CLASS =
  'w-full bg-card border-2 border-ink/10 rounded-lg px-3 py-2 text-xs text-ink transition-all duration-200 focus:outline-none focus:border-ink focus:shadow-press-xs';

export const EdgeInspector: React.FC<EdgeInspectorProps> = ({
  selectedEdge,
  metrics,
  onUpdateEdge,
  onClose,
}) => {
  if (!selectedEdge) return null;

  const { id, data, source, target } = selectedEdge;
  const protocol = data?.protocol || null;
  const pattern = data?.pattern || null;
  const animated = !!data?.animated;

  return (
    <div className="w-[276px] bg-panel border-l-2 border-ink/10 flex flex-col h-full shrink-0 overflow-y-auto custom-scrollbar animate-fade-up">
      <div className="flex items-center justify-between px-5 py-4 border-b-2 border-ink/10 sticky top-0 bg-panel z-[2]">
        <div>
          <h2 className="font-display text-lg text-ink leading-none">Connection</h2>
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

      <div className="p-5 space-y-6">
        {/* Source → target */}
        <div className="bg-card border-2 border-ink/10 rounded-xl p-3 font-mono text-[10px] space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="text-muted uppercase tracking-wider w-10 shrink-0">From</span>
            <span className="text-ink truncate">{source}</span>
          </div>
          <div className="flex items-center gap-2 text-accent pl-10">
            <ArrowRight size={11} weight="bold" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-muted uppercase tracking-wider w-10 shrink-0">To</span>
            <span className="text-ink truncate">{target}</span>
          </div>
        </div>

        <div className="group space-y-1.5">
          <label className={LABEL_CLASS}>Protocol</label>
          <select
            value={protocol || 'none'}
            onChange={(e) =>
              onUpdateEdge(id, {
                protocol: e.target.value === 'none' ? null : (e.target.value as EdgeProtocol),
              })
            }
            className={SELECT_CLASS}
          >
            <option value="none">Not specified</option>
            <option value="https">HTTPS (Secure REST)</option>
            <option value="http">HTTP (REST)</option>
            <option value="grpc">gRPC (Protobuf)</option>
            <option value="graphql">GraphQL</option>
            <option value="ws">WebSockets (ws)</option>
            <option value="tcp">TCP Socket</option>
            <option value="pub-sub">Message Bus (Pub/Sub)</option>
            <option value="amqp">AMQP (RabbitMQ)</option>
          </select>
        </div>

        <div className="group space-y-1.5">
          <label className={LABEL_CLASS}>Communication pattern</label>
          <select
            value={pattern || 'none'}
            onChange={(e) =>
              onUpdateEdge(id, {
                pattern: e.target.value === 'none' ? null : (e.target.value as EdgePattern),
              })
            }
            className={SELECT_CLASS}
          >
            <option value="none">Not specified</option>
            <option value="sync">Synchronous (Request-Reply)</option>
            <option value="async">Asynchronous (Fire & Forget)</option>
            <option value="pub-sub">Publish / Subscribe</option>
            <option value="queue-push">Queue Push / Worker pull</option>
          </select>
        </div>

        {/* Flow toggle */}
        <div className="space-y-1.5">
          <span className={LABEL_CLASS}>Edge flow</span>
          <button
            type="button"
            role="switch"
            aria-checked={animated}
            onClick={() => onUpdateEdge(id, { animated: !animated })}
            className="flex items-center gap-2.5 mt-1"
          >
            <span
              className={`relative inline-flex w-9 h-5 rounded-full border-2 transition-colors duration-200 ${
                animated ? 'bg-accent border-ink' : 'bg-paper border-ink/25'
              }`}
            >
              <span
                className={`absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full transition-all duration-200 ease-out-expo ${
                  animated ? 'left-[18px] bg-paper' : 'left-[3px] bg-ink/40'
                }`}
              />
            </span>
            <span className="text-xs font-medium text-ink">Animate connection flow</span>
          </button>
        </div>

        {metrics && (
          <div className="space-y-2.5 pt-4 border-t border-line">
            <span className="font-mono text-[9px] font-medium uppercase tracking-[0.18em] text-muted block">
              Estimated traffic
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { label: 'Requests', value: `${metrics.rps} rps` },
                { label: 'Latency', value: `~${metrics.latencyMs} ms` },
                { label: 'Bandwidth', value: `${metrics.monthlyGB} GB/mo` },
                { label: 'Req / mo', value: `${metrics.monthlyRequestsM}M` },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="bg-card border-2 border-ink/10 rounded-xl p-2.5 transition-all duration-200 ease-out-expo hover:border-ink hover:shadow-press-xs hover:-translate-y-0.5 cursor-default"
                >
                  <div className="font-mono text-[8px] text-muted uppercase tracking-[0.14em]">
                    {stat.label}
                  </div>
                  <div className="font-mono text-[11px] font-semibold text-accent mt-1">
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>
            <p className="font-mono text-[9px] text-faint leading-relaxed pt-1">
              Derived from upstream traffic flow. Feeds the Network line in the cost estimate.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default EdgeInspector;
