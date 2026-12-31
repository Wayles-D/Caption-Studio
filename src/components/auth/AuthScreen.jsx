/**
 * SIGN IN / CREATE ACCOUNT (V2.8.8) — the first thing after the intro for
 * someone signed out. Log in (email or username), create an account,
 * "Forgot password?", and "Continue with Google". Real accounts (V2.9.140) as
 * soon as the site is given them (src/js/auth.js): then there are no usernames,
 * just an email and a password. Until then they are SIMULATED, and it says so.
 *
 * Every field is checked as you go (src/lib/useForm.js + validation.js) and
 * nothing is sent while a field is wrong. What was typed — never a password —
 * is kept if the page reloads; "Start over" clears it.
 *
 * `method="post"`: should the page's code ever fail, the browser sends the form
 * itself, and a password must not end up in the address.
 *
 * Wide screens: a photo panel (always dark, light text on it on purpose)
 * beside the form. Phones: the form alone, under the mark. The form follows
 * the light/dark theme.
 */
import { useEffect, useState } from 'react';
import { useAuthStore } from '../../store/authStore.js';
import { googleOffered, requestPasswordReset, resendConfirmation, REAL_ACCOUNTS, usernameAvailable } from '../../js/auth.js';
import { rules } from '../../lib/validation.js';
import { useForm } from '../../lib/useForm.js';
import { PasswordInput } from '../ui/PasswordInput.jsx';
import { BrandMark, LiveMark } from '../BrandMark.jsx';

const INPUT = `w-full h-11 px-3.5 rounded-xl bg-[var(--bg-input)] border text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]
  outline-none transition-colors focus:border-[var(--text-secondary)]`;
const inputClass = (error) => `${INPUT} ${error ? 'border-[var(--auth-error)]' : 'border-[var(--border-color)]'}`;
const PRIMARY = `w-full h-11 rounded-xl border-0 bg-[var(--accent-color)] text-[var(--text-on-accent)] text-[14px] font-semibold cursor-pointer
  transition-[opacity,transform] active:scale-[0.99] disabled:opacity-60 disabled:cursor-default`;
const SECONDARY = `w-full h-11 rounded-xl border border-[var(--border-color)] bg-transparent text-[var(--text-primary)] text-[14px] font-semibold cursor-pointer
  flex items-center justify-center gap-2.5 transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-60 disabled:cursor-default`;
const LINK = 'border-0 bg-transparent p-0 text-[13px] font-semibold text-[var(--text-primary)] underline underline-offset-2 cursor-pointer hover:opacity-80';

const GoogleG = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2A11.9 11.9 0 0 1 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3a12 12 0 0 1-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>
);

/** A labelled field with its hint and its error (the error replaces the hint while it shows). */
function Field({ label, name, error, hint, children, aside }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={name} className="text-[13px] font-medium text-[var(--text-secondary)]">{label}</label>
        {aside}
      </div>
      {children}
      {error
        ? <p id={`${name}-error`} role="alert" className="m-0 text-[12.5px] leading-snug text-[var(--auth-error)]">{error}</p>
        : hint && <p className="m-0 text-[12px] leading-snug text-[var(--text-muted)]">{hint}</p>}
    </div>
  );
}

function FormProblem({ children }) {
  return children ? <div role="alert" id="auth-problem" className="px-3.5 py-2.5 rounded-xl text-[13px] leading-snug text-[var(--auth-error)] bg-[color-mix(in_srgb,var(--auth-error)_10%,transparent)] border border-[color-mix(in_srgb,var(--auth-error)_35%,transparent)]">{children}</div> : null;
}

const Divider = () => (
  <div className="flex items-center gap-3 text-[12px] text-[var(--text-muted)]" aria-hidden="true">
    <span className="h-px flex-1 bg-[var(--border-color)]" />or<span className="h-px flex-1 bg-[var(--border-color)]" />
  </div>
);

// ── Log in ───────────────────────────────────────────────────────────────

/** "Continue with Google", where it is switched on. */
function Google({ onGoogle }) {
  const [offered, setOffered] = useState(!REAL_ACCOUNTS);
  useEffect(() => { let here = true; googleOffered().then((yes) => { if (here) setOffered(yes); }); return () => { here = false; }; }, []);
  if (!offered) return null;
  return (
    <>
      <button type="button" className={SECONDARY} onClick={onGoogle} id="auth-google"><GoogleG />Continue with Google</button>
      <Divider />
    </>
  );
}

function LogIn({ go, onGoogle }) {
  const signIn = useAuthStore((s) => s.signIn);
  const notice = useAuthStore((s) => s.notice);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const form = useForm({
    initial: { identifier: '', password: '' },
    rules: { identifier: REAL_ACCOUNTS ? rules.email : rules.identifier, password: rules.password },
    draftKey: 'login', draftFields: ['identifier']
  });
  const submit = form.handleSubmit(async ({ identifier, password }) => {
    setBusy(true); setProblem(null);
    const { error } = await signIn({ identifier, password });
    setBusy(false);
    if (error) setProblem(error.message);
    else form.clearDraft();
  });
  return (
    <form onSubmit={submit} method="post" noValidate className="flex flex-col gap-5" id="auth-login">
      <header className="flex flex-col gap-1.5">
        <h1 className="m-0 text-[26px] font-semibold tracking-[-0.025em]">Welcome back</h1>
        <p className="m-0 text-[14px] text-[var(--text-secondary)]">Log in to carry on with your projects.</p>
      </header>
      <Google onGoogle={onGoogle} />
      <FormProblem>{problem || notice}</FormProblem>
      <Field label={REAL_ACCOUNTS ? 'Email' : 'Email or username'} name="identifier" error={form.errors.identifier}>
        <input {...form.field('identifier')} className={inputClass(form.errors.identifier)} autoComplete="username" autoCapitalize="none" spellCheck={false} inputMode={REAL_ACCOUNTS ? 'email' : undefined} placeholder={REAL_ACCOUNTS ? 'you@example.com' : 'you@example.com or @username'} />
      </Field>
      <Field label="Password" name="password" error={form.errors.password}
        aside={<button type="button" className={`${LINK} no-underline text-[12.5px]`} onClick={() => go('forgot')} id="auth-forgot-link">Forgot password?</button>}>
        <PasswordInput {...form.field('password')} className={inputClass(form.errors.password)} autoComplete="current-password" />
      </Field>
      <button type="submit" className={PRIMARY} disabled={busy} id="auth-login-submit">{busy ? 'Logging in…' : 'Log in'}</button>
      <p className="m-0 text-center text-[13px] text-[var(--text-secondary)]">
        New to bhYnd? <button type="button" className={LINK} onClick={() => go('signup')} id="auth-to-signup">Create an account</button>
      </p>
    </form>
  );
}

// ── Create an account ────────────────────────────────────────────────────

function SignUp({ go, onGoogle }) {
  const signUp = useAuthStore((s) => s.signUp);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const form = useForm({
    initial: { name: '', username: '', email: '', password: '', confirmPassword: '', terms: false },
    rules: {
      name: rules.name,
      // Taken usernames are known here, so the form says so before sending.
      username: (v) => (REAL_ACCOUNTS ? null : rules.username(v) || (usernameAvailable(v) ? null : 'That username is taken. Try another.')),
      email: rules.email,
      password: rules.newPassword,
      // The password can be shown as it is typed: once is enough.
      confirmPassword: REAL_ACCOUNTS ? () => null : rules.confirmPassword,
      terms: rules.terms
    },
    draftKey: 'signup', draftFields: ['name', 'username', 'email']
  });
  const submit = form.handleSubmit(async ({ name, username, email, password }) => {
    setBusy(true); setProblem(null);
    const { error, confirm: address } = await signUp({ name, username: username.replace(/^@/, ''), email, password });
    setBusy(false);
    if (error) setProblem(error.message);
    else { form.clearDraft(); if (address) setConfirm(address); }
  });
  if (confirm) return <ConfirmEmail email={confirm} go={go} />;
  return (
    <form onSubmit={submit} method="post" noValidate className="flex flex-col gap-5" id="auth-signup">
      <header className="flex flex-col gap-1.5">
        <h1 className="m-0 text-[26px] font-semibold tracking-[-0.025em]">Create your account</h1>
        <p className="m-0 text-[14px] text-[var(--text-secondary)]">Free. Captions, text behind you and sound, in one editor.</p>
      </header>
      <Google onGoogle={onGoogle} />
      <FormProblem>{problem}</FormProblem>
      <Field label="Full name" name="name" error={form.errors.name}>
        <input {...form.field('name')} className={inputClass(form.errors.name)} autoComplete="name" placeholder="Your name" />
      </Field>
      {!REAL_ACCOUNTS && <Field label="Username" name="username" error={form.errors.username} hint="3 to 20 letters, numbers, dots or underscores.">
        <div className="relative">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[14px] text-[var(--text-muted)] pointer-events-none" aria-hidden="true">@</span>
          <input {...form.field('username')} className={`${inputClass(form.errors.username)} pl-8`} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={21} placeholder="yourname" />
        </div>
      </Field>}
      <Field label="Email" name="email" error={form.errors.email}>
        <input {...form.field('email')} type="email" inputMode="email" className={inputClass(form.errors.email)} autoComplete="email" autoCapitalize="none" spellCheck={false} placeholder="you@example.com" />
      </Field>
      <Field label="Password" name="password" error={form.errors.password} hint="At least 8 characters, with a letter and a number.">
        <PasswordInput {...form.field('password')} className={inputClass(form.errors.password)} autoComplete="new-password" />
      </Field>
      {!REAL_ACCOUNTS && <Field label="Confirm password" name="confirmPassword" error={form.errors.confirmPassword}>
        <PasswordInput {...form.field('confirmPassword')} className={inputClass(form.errors.confirmPassword)} autoComplete="new-password" />
      </Field>}
      <div className="flex flex-col gap-1.5">
        <label className="flex items-start gap-2.5 text-[13px] leading-snug text-[var(--text-secondary)] cursor-pointer">
          <input {...form.field('terms', { type: 'checkbox' })} type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent-color)] cursor-pointer" />
          I agree to the terms of use and the privacy policy.
        </label>
        {form.errors.terms && <p id="terms-error" role="alert" className="m-0 text-[12.5px] text-[var(--auth-error)]">{form.errors.terms}</p>}
      </div>
      <button type="submit" className={PRIMARY} disabled={busy} id="auth-signup-submit">{busy ? 'Creating your account…' : 'Create account'}</button>
      <p className="m-0 text-center text-[13px] text-[var(--text-secondary)]">
        Already have an account? <button type="button" className={LINK} onClick={() => go('login')} id="auth-to-login">Log in</button>
      </p>
      {form.hasDraft && (
        <p className="m-0 -mt-2 text-center text-[12.5px] text-[var(--text-muted)]">
          Your answers are kept on this device. <button type="button" className={`${LINK} text-[12.5px] text-[var(--text-secondary)]`} onClick={form.reset} id="auth-start-over">Start over</button>
        </p>
      )}
    </form>
  );
}

/** The address is confirmed from the email; the link signs them in, on whichever device it is opened. */
function ConfirmEmail({ email, go }) {
  const [again, setAgain] = useState(null); // null | 'sending' | 'sent' | a problem
  return (
    <div className="flex flex-col gap-5" id="auth-confirm-sent">
      <header className="flex flex-col gap-1.5">
        <h1 className="m-0 text-[26px] font-semibold tracking-[-0.025em]">Check your email</h1>
        <p className="m-0 text-[14px] leading-relaxed text-[var(--text-secondary)]">We sent a link to <strong className="text-[var(--text-primary)] font-semibold">{email}</strong>. Open it and you’re in.</p>
        <p className="m-0 text-[12.5px] text-[var(--text-muted)]" role="status">{again === 'sent' ? 'Sent again. Look in your spam folder too.' : again && again !== 'sending' ? again : 'Nothing there? Look in your spam folder.'}</p>
      </header>
      <button type="button" className={PRIMARY} onClick={() => go('login')}>Back to log in</button>
      <button type="button" className={`${LINK} self-center`} id="auth-resend" disabled={again === 'sending'}
        onClick={async () => { setAgain('sending'); const { error } = await resendConfirmation(email); setAgain(error ? error.message : 'sent'); }}>Send it again</button>
    </div>
  );
}

/** From a reset link: choose a new password, and straight in. */
function NewPassword() {
  const setNewPassword = useAuthStore((s) => s.setNewPassword);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const form = useForm({ initial: { password: '' }, rules: { password: rules.newPassword } });
  const submit = form.handleSubmit(async ({ password }) => {
    setBusy(true); setProblem(null);
    const { error } = await setNewPassword(password);
    setBusy(false);
    if (error) setProblem(error.message);
  });
  return (
    <form onSubmit={submit} method="post" noValidate className="flex flex-col gap-5" id="auth-new-password">
      <header className="flex flex-col gap-1.5">
        <h1 className="m-0 text-[26px] font-semibold tracking-[-0.025em]">Choose a new password</h1>
        <p className="m-0 text-[14px] text-[var(--text-secondary)]">Then you’re back in your projects.</p>
      </header>
      <FormProblem>{problem}</FormProblem>
      <Field label="New password" name="password" error={form.errors.password} hint="At least 8 characters, with a letter and a number.">
        <PasswordInput {...form.field('password')} className={inputClass(form.errors.password)} autoComplete="new-password" />
      </Field>
      <button type="submit" className={PRIMARY} disabled={busy} id="auth-new-password-submit">{busy ? 'Saving…' : 'Save and continue'}</button>
    </form>
  );
}

// ── Forgot password ──────────────────────────────────────────────────────

function Forgot({ go }) {
  const [sentTo, setSentTo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const form = useForm({ initial: { email: '' }, rules: { email: rules.email }, draftKey: 'forgot', draftFields: ['email'] });
  const submit = form.handleSubmit(async ({ email }) => {
    setBusy(true); setProblem(null);
    const { error } = await requestPasswordReset(email);
    setBusy(false);
    if (error) { setProblem(error.message); return; }
    form.clearDraft();
    setSentTo(email.trim());
  });
  if (sentTo) {
    return (
      <div className="flex flex-col gap-5" id="auth-reset-sent">
        <header className="flex flex-col gap-1.5">
          <h1 className="m-0 text-[26px] font-semibold tracking-[-0.025em]">Check your email</h1>
          <p className="m-0 text-[14px] leading-relaxed text-[var(--text-secondary)]">If there’s an account for <strong className="text-[var(--text-primary)] font-semibold">{sentTo}</strong>, a link to reset the password is on its way.</p>
          <p className="m-0 text-[12.5px] text-[var(--text-muted)]">{REAL_ACCOUNTS ? 'Nothing there? Look in your spam folder.' : 'Simulated for now: no email is actually sent.'}</p>
        </header>
        <button type="button" className={PRIMARY} onClick={() => go('login')}>Back to log in</button>
      </div>
    );
  }
  return (
    <form onSubmit={submit} method="post" noValidate className="flex flex-col gap-5" id="auth-forgot">
      <header className="flex flex-col gap-1.5">
        <h1 className="m-0 text-[26px] font-semibold tracking-[-0.025em]">Reset your password</h1>
        <p className="m-0 text-[14px] text-[var(--text-secondary)]">Enter the email you signed up with and we’ll send you a link.</p>
      </header>
      <FormProblem>{problem}</FormProblem>
      <Field label="Email" name="email" error={form.errors.email}>
        <input {...form.field('email')} type="email" inputMode="email" className={inputClass(form.errors.email)} autoComplete="email" autoCapitalize="none" spellCheck={false} placeholder="you@example.com" />
      </Field>
      <button type="submit" className={PRIMARY} disabled={busy} id="auth-forgot-submit">{busy ? 'Sending…' : 'Send reset link'}</button>
      <button type="button" className={`${LINK} self-center`} onClick={() => go('login')}>Back to log in</button>
    </form>
  );
}

// ── "Continue with Google", simulated ────────────────────────────────────

function GoogleDialog({ onClose }) {
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const form = useForm({ initial: { name: '', email: '' }, rules: { name: rules.name, email: rules.email }, draftKey: 'google', draftFields: ['name', 'email'] });
  const go = async (fields) => {
    setBusy(true); setProblem(null);
    const { error } = await signInWithGoogle(fields);
    setBusy(false);
    if (error) setProblem(error.message);
    else form.clearDraft();
  };
  return (
    <div className="fixed inset-0 z-[10] grid place-items-center bg-black/55 backdrop-blur-[2px] p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="google-title" id="auth-google-dialog"
        className="bhynd-pop w-full max-w-[400px] rounded-2xl border border-[var(--border-color)] bg-[var(--bg-raised)] shadow-[var(--shadow-lg)] p-5 flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 id="google-title" className="m-0 flex items-center gap-2 text-[16px] font-semibold text-[var(--text-primary)]"><GoogleG />Sign in with Google</h2>
            <p className="m-0 text-[12.5px] text-[var(--text-muted)]">Simulated: no Google account is contacted.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="h-8 w-8 grid place-items-center rounded-lg border-0 bg-transparent text-[var(--text-muted)] cursor-pointer hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <FormProblem>{problem}</FormProblem>
        <form onSubmit={form.handleSubmit(go)} method="post" noValidate className="flex flex-col gap-4">
          <Field label="Name" name="name" error={form.errors.name}>
            <input {...form.field('name')} className={inputClass(form.errors.name)} autoComplete="name" placeholder="Your name" />
          </Field>
          <Field label="Google email" name="email" error={form.errors.email}>
            <input {...form.field('email')} type="email" inputMode="email" className={inputClass(form.errors.email)} autoComplete="email" autoCapitalize="none" spellCheck={false} placeholder="you@gmail.com" />
          </Field>
          <button type="submit" className={PRIMARY} disabled={busy} id="auth-google-continue">{busy ? 'Signing in…' : 'Continue'}</button>
        </form>
      </div>
    </div>
  );
}

// ── The screen ───────────────────────────────────────────────────────────

export function AuthScreen({ ready = true }) {
  const [view, setView] = useState('login');
  const [google, setGoogle] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const signInAsTestAccount = useAuthStore((s) => s.signInAsTestAccount);
  const recovery = useAuthStore((s) => s.recovery);
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);
  const onGoogle = REAL_ACCOUNTS
    ? async () => { const { error } = await signInWithGoogle(); if (error) useAuthStore.setState({ notice: error.message }); }
    : () => setGoogle(true);
  return (
    <div id="auth-screen" className="bhynd-home fixed inset-0 z-[160] flex bg-[var(--bg-app)] text-[var(--text-primary)] font-[family-name:var(--font-main)] antialiased">
      {/* The photo panel (wide screens): dark in both themes, light text on purpose. */}
      <aside className="relative hidden lg:flex w-[44%] max-w-[640px] overflow-hidden bg-[#0b0b0d] text-white">
        <img src="/home/studio.webp" srcSet="/home/studio-760.webp 760w, /home/studio.webp 1376w" sizes="44vw" alt="" draggable={false} decoding="async"
          className="absolute inset-0 w-full h-full object-cover opacity-80" style={{ objectPosition: '40% 50%' }} />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/40" />
        <LiveMark className="absolute -right-[18%] top-[8%] h-[70%] w-auto opacity-[0.12] text-white pointer-events-none" />
        <div className="relative flex flex-col justify-between p-10 w-full">
          <span className="flex items-center gap-2.5"><BrandMark className="h-8 w-8" /><span className="font-semibold text-[18px] tracking-[-0.02em]">bhYnd</span></span>
          <div className="flex flex-col gap-3 max-w-[420px]">
            <p className="m-0 text-[34px] leading-[1.08] font-semibold tracking-[-0.03em]">Captions that move. Text that lives behind you.</p>
            <p className="m-0 text-[14.5px] leading-relaxed text-white/75">Auto captions, sound that follows your words, and lists that build as you speak.</p>
          </div>
        </div>
      </aside>

      {/* The form */}
      <main className={`flex-1 min-w-0 overflow-y-auto ${ready ? 'bhynd-home-rise' : 'opacity-0'}`}>
        <div className="min-h-full flex flex-col items-center justify-center px-5 py-10">
          <div className="w-full max-w-[400px] flex flex-col gap-8">
            <span className="flex lg:hidden items-center gap-2.5"><BrandMark className="h-8 w-8" /><span className="font-semibold text-[18px] tracking-[-0.02em]">bhYnd</span></span>
            {recovery ? <NewPassword /> : (
              <>
                {view === 'login' && <LogIn go={setView} onGoogle={onGoogle} />}
                {view === 'signup' && <SignUp go={setView} onGoogle={onGoogle} />}
                {view === 'forgot' && <Forgot go={setView} />}
              </>
            )}
            {!REAL_ACCOUNTS && <div className="flex flex-col gap-3 pt-5 border-t border-[var(--border-subtle)]">
              {view === 'login' && (
                <button type="button" className={SECONDARY} id="auth-test-account" disabled={testBusy}
                  onClick={async () => { setTestBusy(true); await signInAsTestAccount(); setTestBusy(false); }}>
                  {testBusy ? 'Signing in…' : 'Use the test account (@wayles)'}
                </button>
              )}
              <p className="m-0 text-[12px] leading-relaxed text-[var(--text-muted)] text-center">Accounts are simulated for now and kept on this device only.</p>
            </div>}
          </div>
        </div>
      </main>
      {google && <GoogleDialog onClose={() => setGoogle(false)} />}
    </div>
  );
}
