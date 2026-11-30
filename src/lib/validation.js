/**
 * FORM RULES (V2.8.8) — one place for what a valid name, username, email or
 * password is, and how to say it isn't, in plain words. Each rule takes the
 * value (and all the form's values) and returns an error message or null.
 */

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const USERNAME_PATTERN = /^[a-z0-9_][a-z0-9._]{2,19}$/i;
export const PASSWORD_MIN = 8;

export const rules = {
  name: (v) => {
    const s = String(v || '').trim();
    if (!s) return 'Enter your name.';
    if (s.length < 2) return 'Your name needs at least 2 letters.';
    if (s.length > 50) return 'Keep your name under 50 characters.';
    return null;
  },
  username: (v) => {
    const s = String(v || '').trim().replace(/^@/, '');
    if (!s) return 'Choose a username.';
    if (s.length < 3 || s.length > 20) return 'Usernames are 3 to 20 characters long.';
    if (!USERNAME_PATTERN.test(s)) return 'Use only letters, numbers, dots or underscores, and don’t start with a dot.';
    return null;
  },
  email: (v) => {
    const s = String(v || '').trim();
    if (!s) return 'Enter your email address.';
    if (!EMAIL_PATTERN.test(s)) return 'That email address doesn’t look right. Check for a typo, like a missing @ or dot.';
    return null;
  },
  newPassword: (v) => {
    const s = String(v || '');
    if (!s) return 'Choose a password.';
    if (s.length < PASSWORD_MIN || !/[a-z]/i.test(s) || !/\d/.test(s)) return `Use at least ${PASSWORD_MIN} characters, with at least one letter and one number.`;
    return null;
  },
  confirmPassword: (v, all) => {
    if (!v) return 'Type your password again.';
    return v === all.password ? null : 'The passwords don’t match.';
  },
  terms: (v) => (v ? null : 'Please agree to the terms to create your account.'),
  identifier: (v) => (String(v || '').trim() ? null : 'Enter your email or username.'),
  password: (v) => (v ? null : 'Enter your password.')
};
