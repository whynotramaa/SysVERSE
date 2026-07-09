import React, { useState } from 'react';
import { Link, useNavigate, Navigate } from 'react-router-dom';
import { ArrowRight } from 'phosphor-react';
import { useAuth } from '../../hooks/useAuth';
import { AuthLayout, AuthField, AuthError } from './AuthLayout';

export const LoginPage: React.FC = () => {
  const { user, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  if (user) {
    return <Navigate to="/canvas" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await login(email, password);
      navigate('/canvas');
    } catch (err: any) {
      setError(err.message || 'Login failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      quote="A whiteboard flatters every architecture. A drafting table makes it answer questions."
      attribution="The SysVERSE house rule"
    >
      <div className="animate-fade-up">
        <p className="tag-mono mb-5">Welcome back</p>
        <h1 className="font-display text-5xl leading-[1.02] text-ink mb-3">
          Back to the <em className="text-accent">board</em>.
        </h1>
        <p className="text-ink-soft mb-10">Sign in to pick up your drafts where you left them.</p>
      </div>

      {error && <AuthError message={error} />}

      <form onSubmit={handleSubmit} className="space-y-6">
        <AuthField
          label="Email address"
          type="email"
          value={email}
          onChange={setEmail}
          placeholder="you@studio.com"
          autoFocus
          delay={100}
        />
        <AuthField
          label="Password"
          type="password"
          value={password}
          onChange={setPassword}
          placeholder="••••••••"
          delay={180}
        />
        <div className="animate-fade-up pt-2" style={{ animationDelay: '260ms' }}>
          <button
            type="submit"
            disabled={loading}
            className="btn-press-accent group w-full text-base px-7 py-4 rounded-xl disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:translate-x-0 disabled:hover:translate-y-0 disabled:hover:shadow-none"
          >
            {loading ? (
              <>
                <span className="w-4 h-4 border-2 border-paper border-t-transparent rounded-full animate-spin" />
                Signing in…
              </>
            ) : (
              <>
                Sign in
                <ArrowRight size={18} weight="bold" className="arrow-slide" />
              </>
            )}
          </button>
        </div>
      </form>

      <p
        className="mt-10 text-sm text-ink-soft animate-fade-up"
        style={{ animationDelay: '340ms' }}
      >
        New to the studio?{' '}
        <Link to="/register" className="link-ink font-semibold">
          Create an account
        </Link>
      </p>
    </AuthLayout>
  );
};

export default LoginPage;
