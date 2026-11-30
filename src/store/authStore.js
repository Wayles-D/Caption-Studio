/**
 * WHO IS SIGNED IN (V2.8.8), for React: the user (or null), read from the
 * session once at start — synchronously, so the login screen never flashes
 * for someone already signed in — and kept in step as they sign in or out.
 * The accounts themselves: src/js/auth.js.
 */
import { create } from 'zustand';
import * as auth from '../js/auth.js';

export const useAuthStore = create((set) => ({
  user: auth.getSessionUser(),

  async signIn(fields) {
    const result = await auth.signIn(fields);
    if (result.user) set({ user: result.user });
    return result;
  },
  async signUp(fields) {
    const result = await auth.signUp(fields);
    if (result.user) set({ user: result.user });
    return result;
  },
  async signInWithGoogle(fields) {
    const result = await auth.signInWithGoogle(fields);
    if (result.user) set({ user: result.user });
    return result;
  },
  async signInAsTestAccount() {
    const result = await auth.signInAsTestAccount();
    set({ user: result.user });
    return result;
  },
  signOut() {
    auth.signOut();
    set({ user: null });
  }
}));
