import React, { useState, useEffect } from 'react';
import { useAuth } from '../hooks/useAuth';

interface ToolbarProps {
  title: string;
  onTitleChange: (title: string) => void;
  onSave: () => void;
  onNew: () => void;
  onExport: () => void;
  onSimulate: () => void;
  isSaving: boolean;
  isSimulating: boolean;
  saveMessage: string | null;
  hasUnsavedChanges: boolean;
  monthlyCostEstimate: number | null;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  title,
  onTitleChange,
  onSave,
  onNew,
  onExport,
  onSimulate,
  isSaving,
  isSimulating,
  saveMessage,
  hasUnsavedChanges,
  monthlyCostEstimate,
}) => {
  const { user, logout } = useAuth();
  const [isEditing, setIsEditing] = useState(false);
  const [localTitle, setLocalTitle] = useState(title);

  useEffect(() => {
    setLocalTitle(title);
  }, [title]);

  const handleBlur = () => {
    setIsEditing(false);
    if (localTitle.trim() !== '') {
      onTitleChange(localTitle.trim());
    } else {
      setLocalTitle(title);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleBlur();
    }
    if (e.key === 'Escape') {
      setLocalTitle(title);
      setIsEditing(false);
    }
  };

  return React.createElement(
    'header',
    { className: 'h-14 bg-[#111111] border-b border-[#1f1f1f] px-6 flex items-center justify-between font-sans shrink-0' },
    React.createElement(
      'div',
      { className: 'flex items-center gap-4' },
      isEditing
        ? React.createElement('input', {
            type: 'text',
            value: localTitle,
            onChange: (e) => setLocalTitle(e.target.value),
            onBlur: handleBlur,
            onKeyDown: handleKeyDown,
            autoFocus: true,
            className: 'bg-[#161616] border border-[#6366f1] text-[#e5e5e5] text-lg font-semibold px-2 py-0.5 rounded focus:outline-none w-64 font-sans'
          })
        : React.createElement(
            'h1',
            {
              onClick: () => setIsEditing(true),
              className: 'text-lg font-semibold text-[#e5e5e5] cursor-pointer hover:bg-[#161616] px-2 py-0.5 rounded border border-transparent hover:border-[#2a2a2a] transition-all flex items-center gap-2 font-sans'
            },
            title,
            hasUnsavedChanges && React.createElement('span', { className: 'w-1.5 h-1.5 rounded-full bg-[#6366f1]', title: 'Unsaved changes' })
          ),
      React.createElement(
        'div',
        {
          className: `text-xs text-[#22c55e] font-mono transition-opacity duration-500 flex items-center gap-1.5 ${
            saveMessage ? 'opacity-100' : 'opacity-0'
          }`
        },
        React.createElement('span', { className: 'w-1.5 h-1.5 rounded-full bg-[#22c55e] animate-ping' }),
        saveMessage || 'Saved'
      ),
      monthlyCostEstimate !== null && monthlyCostEstimate > 0 && React.createElement(
        'div',
        { className: 'flex items-center gap-1.5 bg-[#6366f1]/10 border border-[#6366f1]/20 px-2.5 py-1 rounded text-[11px] font-mono text-[#6366f1]' },
        `~$${monthlyCostEstimate.toFixed(0)}/mo`
      )
    ),
    React.createElement(
      'div',
      { className: 'flex items-center gap-2' },
      React.createElement(
        'button',
        {
          onClick: onSimulate,
          disabled: isSimulating,
          className: `bg-transparent hover:bg-[#22c55e]/10 border rounded px-3 py-1.5 text-xs font-semibold tracking-wide transition-all flex items-center gap-1.5 font-sans ${
            isSimulating
              ? 'text-[#22c55e] border-[#22c55e]/30 animate-pulse'
              : 'text-[#666666] hover:text-[#22c55e] border-[#2a2a2a] hover:border-[#22c55e]/30'
          }`
        },
        isSimulating && React.createElement('div', { className: 'w-3 h-3 border-2 border-[#22c55e] border-t-transparent rounded-full animate-spin' }),
        isSimulating ? 'Running...' : '▶ Simulate'
      ),

      React.createElement(
        'button',
        {
          onClick: onNew,
          className: 'bg-transparent hover:bg-[#161616] text-[#666666] hover:text-[#e5e5e5] border border-[#2a2a2a] rounded px-3.5 py-1.5 text-xs font-semibold tracking-wide transition-all font-sans'
        },
        'New'
      ),
      React.createElement(
        'button',
        {
          onClick: onSave,
          disabled: isSaving,
          className: 'bg-[#6366f1] hover:bg-[#4f46e5] text-white rounded px-4 py-1.5 text-xs font-semibold tracking-wide transition-all disabled:opacity-50 flex items-center gap-2 font-sans'
        },
        isSaving && React.createElement('div', { className: 'w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin' }),
        isSaving ? 'Saving...' : 'Save'
      ),
      React.createElement(
        'button',
        {
          onClick: onExport,
          className: 'bg-transparent hover:bg-[#161616] text-[#666666] hover:text-[#e5e5e5] border border-[#2a2a2a] rounded px-3.5 py-1.5 text-xs font-semibold tracking-wide transition-all font-sans'
        },
        'Export JSON'
      ),
      React.createElement('div', { className: 'w-px h-5 bg-[#1f1f1f] mx-1' }),
      React.createElement(
        'div',
        { className: 'flex items-center gap-3' },
        React.createElement(
          'span',
          { className: 'text-xs text-[#666666] font-mono hidden sm:inline' },
          user?.name || user?.email
        ),
        React.createElement(
          'button',
          {
            onClick: logout,
            className: 'bg-transparent hover:bg-red-500/10 text-[#666666] hover:text-red-500 border border-[#1f1f1f] hover:border-red-500/20 rounded px-3 py-1.5 text-xs font-semibold transition-all font-sans'
          },
          'Logout'
        )
      )
    )
  );
};

export default Toolbar;
