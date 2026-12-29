import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import { api } from '../services/api';
import type { User } from '../types';

const FALLBACK_USER: User = {
  id: 'usr_public',
  email: 'workspace@framedrop.local',
  displayName: 'FrameDrop Studio',
  autoOptimise: false,
  defaultTimezone: 'UTC',
};

interface AuthContextValue {
  user: User;
  loading: boolean;
  updateUser: (partial: Partial<User>) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User>(FALLBACK_USER);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<User>('/api/auth/me')
      .then(setUser)
      .catch(() => setUser(FALLBACK_USER))
      .finally(() => setLoading(false));
  }, []);

  const updateUser = useCallback((partial: Partial<User>) => {
    setUser((prev) => ({ ...prev, ...partial }));
  }, []);

  return <AuthContext.Provider value={{ user, loading, updateUser }}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
