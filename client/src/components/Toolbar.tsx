import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Play, FloppyDisk, DownloadSimple, FilePlus, PencilSimple, SignOut, CheckCircle, Coins } from 'phosphor-react';
import { useAuth } from '../hooks/useAuth';
import { Wordmark } from './brand/Logo';
import { ThemeToggle } from './ThemeToggle';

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
    if (e.key === 'Enter') handleBlur();
    if (e.key === 'Escape') {
      setLocalTitle(title);
      setIsEditing(false);
    }
  };

  return (
    <header className="h-16 bg-panel border-b-2 border-ink/10 px-5 flex items-center justify-between shrink-0 gap-4">
      {/* Brand + document title */}
      <div className="flex items-center gap-5 min-w-0">
        <Wordmark size="sm" />
        <span className="w-px h-6 bg-line" />

        {isEditing ? (
          <input
            type="text"
            value={localTitle}
            onChange={(e) => setLocalTitle(e.target.value)}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
            autoFocus
            className="bg-card border-2 border-ink rounded-lg text-ink text-sm font-semibold px-3 py-1.5 focus:outline-none w-64 shadow-press-xs"
          />
        ) : (
          <button
            onClick={() => setIsEditing(true)}
            className="group flex items-center gap-2 text-sm font-semibold text-ink px-3 py-1.5 rounded-lg border-2 border-transparent hover:border-ink/15 hover:bg-card transition-all duration-200 min-w-0"
            title="Rename architecture"
          >
            <span className="truncate max-w-[220px]">{title}</span>
            <PencilSimple
              size={13}
              className="text-faint opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
            />
            {hasUnsavedChanges && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-accent shrink-0 animate-blink"
                title="Unsaved changes"
              />
            )}
          </button>
        )}

        {/* Save confirmation */}
        <span
          className={`flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-success transition-all duration-500 ${
            saveMessage ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-1'
          }`}
        >
          <CheckCircle size={13} weight="fill" />
          {saveMessage || 'Saved'}
        </span>

        {monthlyCostEstimate !== null && monthlyCostEstimate > 0 && (
          <span className="hidden lg:inline-flex items-center gap-1.5 bg-ink text-paper rounded-lg px-3 py-1.5 font-mono text-[11px] tracking-wide shadow-press-accent-sm">
            ~${monthlyCostEstimate.toFixed(0)}
            <span className="text-paper/50">/mo</span>
          </span>
        )}
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          onClick={onSimulate}
          disabled={isSimulating}
          className={`inline-flex items-center gap-2 rounded-xl border-2 px-4 py-2 text-xs font-semibold transition-all duration-200 ease-out-expo ${
            isSimulating
              ? 'border-success bg-success/10 text-success'
              : 'border-ink/15 text-ink-soft hover:border-success hover:text-success hover:bg-success/5'
          }`}
        >
          {isSimulating ? (
            <span className="w-3 h-3 border-2 border-success border-t-transparent rounded-full animate-spin" />
          ) : (
            <Play size={13} weight="fill" />
          )}
          {isSimulating ? 'Tracing…' : 'Simulate'}
        </button>

        <button
          onClick={onNew}
          className="inline-flex items-center gap-2 rounded-xl border-2 border-ink/15 px-4 py-2 text-xs font-semibold text-ink-soft hover:border-ink hover:text-ink hover:bg-card transition-all duration-200 ease-out-expo"
        >
          <FilePlus size={14} />
          New
        </button>

        <button
          onClick={onExport}
          className="inline-flex items-center gap-2 rounded-xl border-2 border-ink/15 px-4 py-2 text-xs font-semibold text-ink-soft hover:border-ink hover:text-ink hover:bg-card transition-all duration-200 ease-out-expo"
        >
          <DownloadSimple size={14} />
          Export
        </button>

        <Link
          to="/pricing"
          className="inline-flex items-center gap-2 rounded-xl border-2 border-ink/15 px-4 py-2 text-xs font-semibold text-ink-soft hover:border-accent hover:text-accent hover:bg-accent/5 transition-all duration-200 ease-out-expo"
          title="View the full pricing rate card"
        >
          <Coins size={14} />
          Pricing
        </Link>

        <button
          onClick={onSave}
          disabled={isSaving}
          className="btn-press-accent rounded-xl px-5 py-2 text-xs disabled:opacity-60"
        >
          {isSaving ? (
            <span className="w-3 h-3 border-2 border-paper border-t-transparent rounded-full animate-spin" />
          ) : (
            <FloppyDisk size={14} weight="bold" />
          )}
          {isSaving ? 'Saving…' : 'Save'}
        </button>

        <span className="w-px h-6 bg-line mx-1" />

        <ThemeToggle variant="subtle" />

        <span className="hidden md:inline font-mono text-[10px] uppercase tracking-[0.14em] text-muted max-w-[140px] truncate">
          {user?.name || user?.email}
        </span>
        <button
          onClick={logout}
          className="p-2 rounded-lg text-muted border-2 border-transparent hover:text-danger hover:border-danger/25 hover:bg-danger/5 transition-all duration-200"
          title="Log out"
        >
          <SignOut size={15} weight="bold" />
        </button>
      </div>
    </header>
  );
};

export default Toolbar;
