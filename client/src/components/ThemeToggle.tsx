import React from 'react';
import { Sun, Moon } from 'phosphor-react';
import { useTheme } from '../hooks/useTheme';

interface ThemeToggleProps {
  className?: string;
  /** subtle = borderless (for dense toolbars); default = bordered pill */
  variant?: 'default' | 'subtle';
}

/**
 * Segmented sun / moon switch. The active side lights up on the accent-ink
 * pill; the knob slides between the two. Works on paper and ink surfaces.
 */
export const ThemeToggle: React.FC<ThemeToggleProps> = ({ className = '', variant = 'default' }) => {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      onClick={toggleTheme}
      className={`group relative inline-flex items-center rounded-full p-1 transition-colors duration-300 ease-out-expo
        ${
          variant === 'subtle'
            ? 'bg-ink/5 hover:bg-ink/10'
            : 'border-2 border-ink/15 bg-card hover:border-ink/40'
        } ${className}`}
    >
      {/* sliding knob */}
      <span
        className={`absolute top-1 left-1 h-7 w-7 rounded-full bg-ink transition-transform duration-300 ease-out-expo
          ${isDark ? 'translate-x-7' : 'translate-x-0'}`}
        aria-hidden
      />
      <span
        className={`relative z-10 flex h-7 w-7 items-center justify-center rounded-full transition-colors duration-300
          ${isDark ? 'text-muted' : 'text-paper'}`}
        aria-hidden
      >
        <Sun size={15} weight="bold" />
      </span>
      <span
        className={`relative z-10 flex h-7 w-7 items-center justify-center rounded-full transition-colors duration-300
          ${isDark ? 'text-accent' : 'text-muted'}`}
        aria-hidden
      >
        <Moon size={15} weight="bold" />
      </span>
    </button>
  );
};

export default ThemeToggle;
