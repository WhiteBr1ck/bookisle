import { create } from 'zustand';
import { api } from '../lib/api';
import type { AuthUser } from '../lib/types';

interface AuthState {
  user: AuthUser | null;
  checking: boolean;
  checkAuth: () => Promise<AuthUser | null>;
  login: (username: string, password: string) => Promise<AuthUser>;
  register: (username: string, displayName: string, password: string) => Promise<AuthUser>;
  updateProfile: (payload: { username?: string; displayName?: string }) => Promise<AuthUser>;
  changePassword: (payload: { currentPassword: string; newPassword: string }) => Promise<void>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  checking: true,

  checkAuth: async () => {
    set({ checking: true });
    try {
      const user = await api.me();
      set({ user, checking: false });
      return user;
    } catch {
      set({ user: null, checking: false });
      return null;
    }
  },

  login: async (username, password) => {
    const user = await api.login({ username, password });
    set({ user, checking: false });
    return user;
  },

  register: async (username, displayName, password) => {
    const user = await api.register({ username, displayName, password });
    set({ user, checking: false });
    return user;
  },

  updateProfile: async (payload) => {
    const user = await api.updateProfile(payload);
    set({ user });
    return user;
  },

  changePassword: async (payload) => {
    await api.changePassword(payload);
  },

  logout: async () => {
    await api.logout();
    set({ user: null });
  },
}));
