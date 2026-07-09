import React from 'react';
import { Wordmark, LogoMark } from '../brand/Logo';
import { HeroSchematic } from '../brand/Illustrations';
import { ThemeToggle } from '../ThemeToggle';

interface AuthLayoutProps {
  children: React.ReactNode;
  quote: string;
  attribution: string;
}

/**
 * Split-screen auth shell: form on paper (left), drafting-board
 * illustration on ink (right). Children render inside the form column.
 */
export const AuthLayout: React.FC<AuthLayoutProps> = ({ children, quote, attribution }) => (
  <div className="min-h-screen bg-paper text-ink font-sans grid lg:grid-cols-[1fr_1fr]">
    {/* Form column */}
    <div className="flex flex-col px-6 sm:px-12 lg:px-20 py-10">
      <div className="flex items-center justify-between animate-fade-up">
        <Wordmark />
        <ThemeToggle />
      </div>
      <div className="flex-1 flex items-center">
        <div className="w-full max-w-md mx-auto lg:mx-0 py-16">{children}</div>
      </div>
      <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted animate-fade-up">
        SysVERSE — a studio for system design · © 2026
      </p>
    </div>

    {/* Illustration column */}
    <div className="hidden lg:flex relative bg-ink text-paper overflow-hidden flex-col justify-between p-14">
      {/* blueprint grid */}
      <div
        className="absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            'linear-gradient(#F4F1E8 1px, transparent 1px), linear-gradient(90deg, #F4F1E8 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
        aria-hidden
      />
      <div className="relative flex justify-end" aria-hidden>
        <LogoMark size={48} className="text-paper" />
      </div>

      <div className="relative text-paper/90 draw-now animate-fade-up" style={{ animationDelay: '150ms' }}>
        <HeroSchematic className="w-full h-auto max-w-xl mx-auto" />
      </div>

      <blockquote className="relative animate-fade-up" style={{ animationDelay: '300ms' }}>
        <p className="font-display text-3xl leading-snug max-w-md">“{quote}”</p>
        <footer className="mt-4 font-mono text-[11px] uppercase tracking-[0.18em] text-paper/50">
          {attribution}
        </footer>
      </blockquote>
    </div>
  </div>
);

/* ----- shared form controls with micro-interactions ----- */

interface FieldProps {
  label: string;
  type: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  delay?: number;
}

export const AuthField: React.FC<FieldProps> = ({
  label,
  type,
  value,
  onChange,
  placeholder,
  autoFocus,
  delay = 0,
}) => (
  <div className="group animate-fade-up" style={{ animationDelay: `${delay}ms` }}>
    <label className="block font-mono text-[10px] uppercase tracking-[0.2em] text-muted mb-2 transition-colors duration-200 group-focus-within:text-accent">
      {label}
    </label>
    <input
      type={type}
      required
      value={value}
      autoFocus={autoFocus}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className="w-full bg-card border-2 border-ink/15 rounded-xl px-4 py-3.5 text-[15px] text-ink placeholder-faint
        transition-all duration-200 ease-out-expo
        focus:outline-none focus:border-ink focus:shadow-press-xs focus:-translate-y-0.5"
    />
  </div>
);

export const AuthError: React.FC<{ message: string }> = ({ message }) => (
  <div
    key={message}
    className="animate-shake bg-danger/5 border-2 border-danger/30 text-danger text-sm rounded-xl px-4 py-3 mb-6 flex items-start gap-2.5"
    role="alert"
  >
    <span className="font-display text-lg leading-none mt-0.5" aria-hidden>
      !
    </span>
    <span>{message}</span>
  </div>
);

export default AuthLayout;
