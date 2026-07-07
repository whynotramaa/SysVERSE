/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        background: '#0a0a0a',
        surface: '#111111',
        'surface-raised': '#161616',
        border: '#1f1f1f',
        'border-bright': '#2a2a2a',
        'text-primary': '#e5e5e5',
        'text-muted': '#666666',
        'text-ghost': '#333333',
        accent: '#6366f1',
        'accent-dim': '#4f46e5',
        success: '#22c55e',
        danger: '#ef4444',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['Geist Mono', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};
