'use client';

import type { MeResponse } from '@mvc/shared-types';
import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { api, hasSession, logout as bffLogout } from './api';

interface AuthState {
  me: MeResponse | null;
  loading: boolean;
  reload: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState>({ me: null, loading: true, reload: async () => {}, logout: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!hasSession()) {
      setMe(null);
      setLoading(false);
      return;
    }
    try {
      setMe(await api<MeResponse>('auth/me'));
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    await bffLogout();
    setMe(null);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return <AuthContext.Provider value={{ me, loading, reload, logout }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
