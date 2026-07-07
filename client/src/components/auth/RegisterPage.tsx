import React, { useState } from 'react';
import { Link, useNavigate, Navigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

export const RegisterPage: React.FC = () => {
  const { user, register } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  // If already logged in, redirect to canvas
  if (user) {
    return React.createElement(Navigate, { to: '/canvas', replace: true });
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      await register(email, password, name);
      navigate('/canvas');
    } catch (err: any) {
      setError(err.message || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return React.createElement(
    'div',
    { className: 'min-h-screen bg-[#0a0a0a] flex items-center justify-center p-4 font-sans text-[#e5e5e5]' },
    React.createElement(
      'div',
      { className: 'w-full max-w-md bg-[#111111] border border-[#1f1f1f] rounded-lg p-8 shadow-xl shadow-black/50' },
      React.createElement(
        'div',
        { className: 'text-center mb-8' },
        React.createElement('h1', { className: 'text-3xl font-semibold tracking-wider text-[#e5e5e5]' }, 'SysVERSE'),
        React.createElement('p', { className: 'text-sm text-[#666666] mt-2 font-mono' }, 'Create a new account')
      ),
      error && React.createElement(
        'div',
        { className: 'bg-[#ef4444]/10 border border-[#ef4444]/20 text-[#ef4444] text-xs p-3 rounded mb-4 font-mono' },
        error
      ),
      React.createElement(
        'form',
        { onSubmit: handleSubmit, className: 'space-y-5' },
        React.createElement(
          'div',
          null,
          React.createElement('label', { className: 'block text-xs font-mono uppercase tracking-wider text-[#666666] mb-1.5' }, 'Full Name'),
          React.createElement('input', {
            type: 'text',
            required: true,
            value: name,
            onChange: (e) => setName(e.target.value),
            className: 'w-full bg-[#161616] border border-[#2a2a2a] rounded px-3 py-2 text-sm text-[#e5e5e5] placeholder-[#333333] focus:outline-none focus:border-[#6366f1] transition-colors font-mono',
            placeholder: 'John Doe'
          })
        ),
        React.createElement(
          'div',
          null,
          React.createElement('label', { className: 'block text-xs font-mono uppercase tracking-wider text-[#666666] mb-1.5' }, 'Email Address'),
          React.createElement('input', {
            type: 'email',
            required: true,
            value: email,
            onChange: (e) => setEmail(e.target.value),
            className: 'w-full bg-[#161616] border border-[#2a2a2a] rounded px-3 py-2 text-sm text-[#e5e5e5] placeholder-[#333333] focus:outline-none focus:border-[#6366f1] transition-colors font-mono',
            placeholder: 'you@example.com'
          })
        ),
        React.createElement(
          'div',
          null,
          React.createElement('label', { className: 'block text-xs font-mono uppercase tracking-wider text-[#666666] mb-1.5' }, 'Password'),
          React.createElement('input', {
            type: 'password',
            required: true,
            value: password,
            onChange: (e) => setPassword(e.target.value),
            className: 'w-full bg-[#161616] border border-[#2a2a2a] rounded px-3 py-2 text-sm text-[#e5e5e5] placeholder-[#333333] focus:outline-none focus:border-[#6366f1] transition-colors font-mono',
            placeholder: '••••••••'
          })
        ),
        React.createElement(
          'button',
          {
            type: 'submit',
            disabled: loading,
            className: 'w-full bg-[#6366f1] hover:bg-[#4f46e5] text-white rounded py-2.5 text-sm font-semibold tracking-wide transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 font-sans'
          },
          loading && React.createElement('div', { className: 'w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin' }),
          loading ? 'Creating account...' : 'Register'
        )
      ),
      React.createElement(
        'div',
        { className: 'text-center mt-6 text-xs text-[#666666]' },
        'Already have an account? ',
        React.createElement(
          Link,
          { to: '/login', className: 'text-[#6366f1] hover:underline font-semibold' },
          'Sign In'
        )
      )
    )
  );
};

export default RegisterPage;
