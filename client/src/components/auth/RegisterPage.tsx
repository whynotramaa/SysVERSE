import React, { useState } from 'react';
import { Link, useNavigate, Navigate } from 'react-router-dom';
import { ArrowRight } from 'phosphor-react';
import { useAuth } from '../../hooks/useAuth';
import { AuthLayout, AuthField, AuthError } from './AuthLayout';

export const RegisterPage: React.FC = () => {
  const { user, register } = useAuth();
  const [name, setName] = useState('');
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
      await register(email, password, name);
      navigate('/canvas');
    } catch (err: any) {
      setError(err.message || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      quote="Sketch like it’s a napkin. Account like it’s production."
      attribution="Studio principle no. 03"
    >
      <div className="animate-fade-up">
        <p className="tag-mono mb-5">Join the studio</p>
        <h1 className="font-display text-5xl leading-[1.02] text-ink mb-3">
          Your first <em className="text-accent">draft</em> awaits.
        </h1>
        <p className="text-ink-soft mb-10">
          One account, unlimited architectures, live cost estimates.
        </p>
      </div>

      {error && <AuthError message={error} />}

      <form onSubmit={handleSubmit} className="space-y-6">
        <AuthField
          label="Full name"
          type="text"
          value={name}
          onChange={setName}
          placeholder="Ada Lovelace"
          autoFocus
          delay={100}
        />
        <AuthField
          label="Email address"
          type="email"
          value={email}
          onChange={setEmail}
          placeholder="you@studio.com"
          delay={180}
        />
        <AuthField
          label="Password"
          type="password"
          value={password}
          onChange={setPassword}
          placeholder="••••••••"
          delay={260}
        />
        <div className="animate-fade-up pt-2" style={{ animationDelay: '340ms' }}>
          <button
            type="submit"
            disabled={loading}
            className="btn-press-accent group w-full text-base px-7 py-4 rounded-xl disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:translate-x-0 disabled:hover:translate-y-0 disabled:hover:shadow-none"
          >
            {loading ? (
              <>
                <span className="w-4 h-4 border-2 border-paper border-t-transparent rounded-full animate-spin" />
                Creating account…
              </>
            ) : (
              <>
                Create account
                <ArrowRight size={18} weight="bold" className="arrow-slide" />
              </>
            )}
          </button>
        </div>
      </form>

      <p
        className="mt-10 text-sm text-ink-soft animate-fade-up"
        style={{ animationDelay: '420ms' }}
      >
        Already drafting with us?{' '}
        <Link to="/login" className="link-ink font-semibold">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
};

export default RegisterPage;
