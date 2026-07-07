import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

export const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center text-text-primary">
        <div className="w-8 h-8 border-4 border-accent border-t-transparent rounded-full animate-spin"></div>
        <p className="mt-4 text-sm text-text-muted font-mono">Verifying session...</p>
      </div>
    );
  }

  if (!user) {
    return React.createElement(Navigate, { to: '/login', replace: true });
  }

  return React.createElement(React.Fragment, null, children);
};
export default ProtectedRoute;
