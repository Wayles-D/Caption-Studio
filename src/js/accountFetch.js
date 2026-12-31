/**
 * WHO IS ASKING (V2.9.140): with real accounts (./auth.js), what is sent to our
 * own server carries proof of being signed in, so only people with an account
 * can use what costs money there (backend/utils/requireAccount.js). Put on in one
 * place, for every request to our server that changes or makes something;
 * requests to anyone else never carry it.
 */
import { REAL_ACCOUNTS, accessToken } from './auth.js';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000';

/** The header to send, or nothing when there is no account to prove. */
export async function accountHeader() {
  const token = await accessToken().catch(() => null);
  return token ? { Authorization: `Bearer ${token}` } : {};
}

if (REAL_ACCOUNTS && typeof window !== 'undefined') {
  const plain = window.fetch.bind(window);
  window.fetch = async (input, options = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : null;
    const ours = url && (url === API || url.startsWith(`${API}/`));
    if (!ours || !options.method || options.method.toUpperCase() === 'GET' || options.keepalive) return plain(input, options);
    const headers = new Headers(options.headers);
    Object.entries(await accountHeader()).forEach(([k, v]) => headers.set(k, v));
    return plain(input, { ...options, headers });
  };
}
