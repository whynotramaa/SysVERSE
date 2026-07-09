import React from 'react';
import { Link } from 'react-router-dom';

/**
 * Brand mark — the SysVERSE "SV" monogram: an "S" ribbon flowing into a
 * bright "V" check, with a four-point spark at the top right. Rendered in
 * the MongoDB-green brand gradient (deep evergreen → spring green) so it
 * reads as the brand on both paper and ink surfaces.
 */
export const LogoMark: React.FC<{ size?: number; className?: string }> = ({
  size = 28,
  className = '',
}) => {
  const uid = React.useId().replace(/[:]/g, '');
  const gradS = `sv-s-${uid}`;
  const gradV = `sv-v-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      className={className}
      aria-hidden
    >
      <defs>
        <linearGradient id={gradS} x1="20" y1="18" x2="70" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#023430" />
          <stop offset="1" stopColor="#13AA52" />
        </linearGradient>
        <linearGradient id={gradV} x1="32" y1="80" x2="86" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#13AA52" />
          <stop offset="1" stopColor="#00ED64" />
        </linearGradient>
      </defs>

      {/* S ribbon */}
      <path
        d="M72 20 H40 C27 20 22 29 23.5 37 C25 45.5 33 50 43 52 L58 55"
        stroke={`url(#${gradS})`}
        strokeWidth="13"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* V check */}
      <path
        d="M32 55 L52 82 L84 30"
        stroke={`url(#${gradV})`}
        strokeWidth="13"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* four-point spark */}
      <path
        d="M86 8 C87.4 15.6 90.4 18.6 98 20 C90.4 21.4 87.4 24.4 86 32 C84.6 24.4 81.6 21.4 74 20 C81.6 18.6 84.6 15.6 86 8 Z"
        fill="#00ED64"
      />
    </svg>
  );
};

/** Decorative four-point spark — a graphic accent drawn from the logo. */
export const Spark: React.FC<{ size?: number; className?: string; spinning?: boolean }> = ({
  size = 18,
  className = 'text-accent',
  spinning = false,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={`${spinning ? 'spin-slow' : ''} ${className}`}
    aria-hidden
  >
    <path
      d="M12 1 C13.7 8.1 15.9 10.3 23 12 C15.9 13.7 13.7 15.9 12 23 C10.3 15.9 8.1 13.7 1 12 C8.1 10.3 10.3 8.1 12 1 Z"
      fill="currentColor"
    />
  </svg>
);

/** Back-compat alias — some views imported the old name. */
export const Asterisk = Spark;

interface WordmarkProps {
  className?: string;
  /** where clicking the logo takes you */
  to?: string;
  size?: 'sm' | 'md' | 'lg';
  /** set when rendering on a dark/ink surface */
  onInk?: boolean;
}

export const Wordmark: React.FC<WordmarkProps> = ({
  className = '',
  to = '/',
  size = 'md',
  onInk = false,
}) => {
  const textSize = size === 'lg' ? 'text-3xl' : size === 'sm' ? 'text-lg' : 'text-xl';
  const glyph = size === 'lg' ? 34 : size === 'sm' ? 24 : 28;

  return (
    <Link
      to={to}
      className={`group inline-flex items-center gap-2 select-none ${className}`}
      aria-label="SysVERSE home"
    >
      <LogoMark
        size={glyph}
        className="transition-transform duration-300 ease-out-expo group-hover:-rotate-6"
      />
      <span
        className={`font-sans font-bold tracking-tight ${onInk ? 'text-paper' : 'text-ink'} ${textSize} leading-none`}
      >
        Sys<span className="text-accent">VERSE</span>
      </span>
    </Link>
  );
};

export default Wordmark;
