import React, { useState } from 'react';
import { Warning, CheckCircle, Info, WarningOctagon, CaretUp, CaretDown } from 'phosphor-react';
import { ValidationError } from '../constants/validatorRules';

interface ValidationPanelProps {
  errors: ValidationError[];
  onHighlightNodes: (nodeIds: string[]) => void;
  onClearHighlight: () => void;
}

export const ValidationPanel: React.FC<ValidationPanelProps> = ({
  errors,
  onHighlightNodes,
  onClearHighlight
}) => {
  const [isOpen, setIsOpen] = useState(false);

  const errorCount = errors.filter((e) => e.type === 'error').length;
  const warningCount = errors.filter((e) => e.type === 'warning').length;
  const infoCount = errors.filter((e) => e.type === 'info').length;

  const getStatusColor = () => {
    if (errorCount > 0) return 'border-[#ef4444] bg-[#ef4444]/5 text-[#ef4444]';
    if (warningCount > 0) return 'border-[#eab308] bg-[#eab308]/5 text-[#eab308]';
    return 'border-[#22c55e] bg-[#22c55e]/5 text-[#22c55e]';
  };

  const getIcon = (type: 'error' | 'warning' | 'info') => {
    switch (type) {
      case 'error':
        return React.createElement(WarningOctagon, { size: 16, className: 'text-[#ef4444] shrink-0' });
      case 'warning':
        return React.createElement(Warning, { size: 16, className: 'text-[#eab308] shrink-0' });
      case 'info':
        return React.createElement(Info, { size: 16, className: 'text-[#6366f1] shrink-0' });
    }
  };

  return React.createElement(
    'div',
    {
      className: `absolute bottom-0 left-0 right-0 border-t bg-[#111111] z-[4] transition-all duration-300 font-sans ${
        isOpen ? 'h-48' : 'h-10'
      } ${getStatusColor().split(' ')[0]}`
    },
    React.createElement(
      'div',
      {
        onClick: () => setIsOpen(!isOpen),
        className: 'h-10 px-6 flex items-center justify-between cursor-pointer border-b border-[#1f1f1f]/50'
      },
      React.createElement(
        'div',
        { className: 'flex items-center gap-3' },
        errorCount === 0 && warningCount === 0
          ? React.createElement(
              'span',
              { className: 'flex items-center gap-1.5 text-xs text-[#22c55e] font-semibold' },
              React.createElement(CheckCircle, { size: 16 }),
              'Architecture Health: Optimal'
            )
          : React.createElement(
              'span',
              { className: 'flex items-center gap-2 text-xs font-semibold' },
              errorCount > 0 && React.createElement(
                'span',
                { className: 'flex items-center gap-1 text-[#ef4444]' },
                React.createElement(WarningOctagon, { size: 16 }),
                `${errorCount} Issue${errorCount > 1 ? 's' : ''}`
              ),
              warningCount > 0 && React.createElement(
                'span',
                { className: 'flex items-center gap-1 text-[#eab308]' },
                React.createElement(Warning, { size: 16 }),
                `${warningCount} Warning${warningCount > 1 ? 's' : ''}`
              ),
              infoCount > 0 && React.createElement(
                'span',
                { className: 'flex items-center gap-1 text-[#6366f1]' },
                React.createElement(Info, { size: 16 }),
                `${infoCount} Suggestion${infoCount > 1 ? 's' : ''}`
              )
            )
      ),
      React.createElement(
        'div',
        { className: 'text-[#666666] hover:text-[#e5e5e5] transition-all' },
        isOpen ? React.createElement(CaretDown, { size: 16 }) : React.createElement(CaretUp, { size: 16 })
      )
    ),
    isOpen && React.createElement(
      'div',
      { className: 'h-[150px] overflow-y-auto p-4 custom-scrollbar text-xs space-y-2' },
      errors.length === 0
        ? React.createElement(
            'div',
            { className: 'text-[#666666] text-center font-mono py-8' },
            'No architectural issues detected. Good job!'
          )
        : errors.map((err) =>
            React.createElement(
              'div',
              {
                key: err.id,
                onMouseEnter: () => onHighlightNodes(err.affectedNodeIds),
                onMouseLeave: onClearHighlight,
                className: 'flex items-start gap-3 bg-[#161616]/60 border border-[#1f1f1f] rounded p-2 hover:bg-[#161616] hover:border-[#2a2a2a] transition-all cursor-pointer'
              },
              getIcon(err.type),
              React.createElement(
                'span',
                { className: 'text-[#e5e5e5] font-mono text-[11px] leading-relaxed' },
                err.message
              )
            )
          )
    )
  );
};

export default ValidationPanel;
