import React, { createContext, useContext, useEffect, useState } from "react";
import { api, getToken, setToken } from "./api";

interface AuthState {
  user: string | null;
  role: string | null;
  loading: boolean;
  login: (u: string, p: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthState>({
  user: null,
  role: null,
  loading: true,
  login: async () => {},
  logout: () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!getToken()) {
      setLoading(false);
      return;
    }
    api
      .me()
      .then((m) => { setUser(m.username); setRole(m.role); })
      .catch(() => setToken(null))
      .finally(() => setLoading(false));
  }, []);

  const login = async (u: string, p: string) => {
    const res = await api.login(u, p);
    setToken(res.token);
    setUser(u);
    setRole(res.user.role);
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    setRole(null);
  };

  return <AuthContext.Provider value={{ user, role, loading, login, logout }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
