import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { LogoMark } from '../brand/Logo';

export const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-paper flex flex-col items-center justify-center text-ink">
        <LogoMark size={44} className="text-ink animate-pulse" />
        <p className="mt-5 font-mono text-[11px] uppercase tracking-[0.2em] text-muted cursor-blink">
          Verifying session
        </p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

export default ProtectedRoute;
