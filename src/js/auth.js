/**
 * ACCOUNTS. Real ones (V2.9.140, ./authReal.js) as soon as the site is built with
 * VITE_SUPABASE_URL and VITE_SUPABASE_KEY; until then the simulated ones, kept in
 * this browser (./authSimulated.js). Both answer the same calls, and nothing
 * else in the app knows which it is talking to, except the screen that says so.
 */
import * as simulated from './authSimulated.js';
import * as real from './authReal.js';

export const REAL_ACCOUNTS = real.configured;
const auth = REAL_ACCOUNTS ? real : simulated;

export const { getSessionUser, usernameAvailable, signIn, signUp, signInWithGoogle, signInAsTestAccount, requestPasswordReset, signOut } = auth;
/** Real accounts only: the rest of the app hears of a sign-in or out it did not ask for, and of a reset link. */
export const watchSession = real.watchSession;
export const setNewPassword = real.setNewPassword;
export const resendConfirmation = real.resendConfirmation;
export const googleOffered = () => (REAL_ACCOUNTS ? real.googleOffered() : Promise.resolve(true));
/** The proof of who is asking, for our own server; null when there is none to give. */
export const accessToken = () => (REAL_ACCOUNTS ? real.accessToken() : Promise.resolve(null));
/** An id that belongs to a simulated account: its projects go to the first real account signed in on the device. */
export const isSimulatedId = (id) => typeof id === 'string' && id.startsWith('usr_');
