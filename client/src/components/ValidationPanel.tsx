import React, { useState } from 'react';
import { Warning, CheckCircle, Info, WarningOctagon, CaretUp, CaretDown } from 'phosphor-react';
import { ValidationError } from '../constants/validatorRules';

interface ValidationPanelProps {
  errors: ValidationError[];
  onHighlightNodes: (nodeIds: string[]) => void;
  onClearHighlight: () => void;
}

/**
 * Floating "architecture health" instrument — a pill docked bottom-center
 * that expands into a findings card.
 */
export const ValidationPanel: React.FC<ValidationPanelProps> = ({
  errors,
  onHighlightNodes,
  onClearHighlight,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  const errorCount = errors.filter((e) => e.type === 'error').length;
  const warningCount = errors.filter((e) => e.type === 'warning').length;
  const infoCount = errors.filter((e) => e.type === 'info').length;
  const healthy = errorCount === 0 && warningCount === 0;

  const getIcon = (type: 'error' | 'warning' | 'info') => {
    switch (type) {
      case 'error':
        return <WarningOctagon size={15} className="text-danger shrink-0 mt-0.5" weight="fill" />;
      case 'warning':
        return <Warning size={15} className="text-warn shrink-0 mt-0.5" weight="fill" />;
      case 'info':
        return <Info size={15} className="text-accent shrink-0 mt-0.5" weight="fill" />;
    }
  };

  return (
    <div className="absolute bottom-5 left-1/2 -translate-x-1/2 z-[5] flex flex-col items-center gap-2.5 max-w-[92%]">
      {/* Findings card */}
      <div
        className={`w-[420px] max-w-full bg-card border-2 border-ink rounded-2xl shadow-press overflow-hidden transition-all duration-300 ease-out-expo origin-bottom ${
          isOpen
            ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 scale-95 translate-y-3 pointer-events-none h-0 border-0 shadow-none'
        }`}
      >
        <div className="px-4 py-3 border-b border-line flex items-center justify-between">
          <span className="font-mono text-[9px] font-medium uppercase tracking-[0.18em] text-muted">
            Architecture review
          </span>
          <span className="font-display text-sm text-faint">
            {errors.length} finding{errors.length === 1 ? '' : 's'}
          </span>
        </div>
        <div className="max-h-52 overflow-y-auto custom-scrollbar p-3 space-y-2">
          {errors.length === 0 ? (
            <p className="font-display text-xl text-faint text-center py-8">
              Nothing to flag. Ship the sketch.
            </p>
          ) : (
            errors.map((err) => (
              <div
                key={err.id}
                onMouseEnter={() => onHighlightNodes(err.affectedNodeIds)}
                onMouseLeave={onClearHighlight}
                className="flex items-start gap-3 bg-paper border-2 border-ink/10 rounded-xl p-3 hover:border-ink/40 hover:-translate-y-0.5 transition-all duration-200 ease-out-expo cursor-pointer"
              >
                {getIcon(err.type)}
                <span className="text-ink text-[12px] leading-relaxed">{err.message}</span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Status pill */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className={`group flex items-center gap-3 rounded-full border-2 border-ink bg-card pl-4 pr-3 py-2.5 shadow-press-sm transition-all duration-200 ease-out-expo hover:-translate-y-0.5 hover:shadow-press active:translate-y-0 active:shadow-press-xs`}
      >
        {healthy ? (
          <span className="flex items-center gap-2 text-xs font-bold text-success">
            <CheckCircle size={16} weight="fill" />
            Health: optimal
          </span>
        ) : (
          <span className="flex items-center gap-3 text-xs font-bold">
            {errorCount > 0 && (
              <span className="flex items-center gap-1.5 text-danger">
                <WarningOctagon size={15} weight="fill" />
                {errorCount}
              </span>
            )}
            {warningCount > 0 && (
              <span className="flex items-center gap-1.5 text-warn">
                <Warning size={15} weight="fill" />
                {warningCount}
              </span>
            )}
            {infoCount > 0 && (
              <span className="flex items-center gap-1.5 text-accent">
                <Info size={15} weight="fill" />
                {infoCount}
              </span>
            )}
          </span>
        )}
        <span className="w-px h-4 bg-line" />
        <span className="text-muted group-hover:text-ink transition-colors">
          {isOpen ? <CaretDown size={14} weight="bold" /> : <CaretUp size={14} weight="bold" />}
        </span>
      </button>
    </div>
  );
};

export default ValidationPanel;
