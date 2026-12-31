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
  /** Came from a reset link: a new password is chosen before anything else (V2.9.140). */
  recovery: false,
  /** What went wrong with a link or a return from Google, for the login screen. */
  notice: null,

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
  async setNewPassword(password) {
    const result = await auth.setNewPassword(password);
    if (result.user) set({ user: result.user, recovery: false });
    return result;
  },
  signOut() {
    auth.signOut();
    set({ user: null, recovery: false });
  }
}));

// Real accounts (V2.9.140): a return from Google, a confirmed email, a reset
// link, or signed out in another tab. Only what changed is told, so a renewed
// session disturbs nobody.
auth.watchSession(({ user, recovery, problem }) => {
  if (problem) { useAuthStore.setState({ notice: problem }); return; }
  const was = useAuthStore.getState();
  const same = JSON.stringify(was.user) === JSON.stringify(user);
  if (!same || recovery) useAuthStore.setState({ ...(same ? {} : { user }), ...(recovery ? { recovery: true } : {}), ...(user ? { notice: null } : { recovery: false }) });
});
