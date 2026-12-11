/**
 * A PASSWORD FIELD with its own show / hide button (V2.8.8): hidden by
 * default; the eye shows what was typed, the struck-through eye hides it
 * again. Used for every password in the app — never a bare type="password" —
 * and every other secret typed in, such as an AI service's key (`thing="key"`).
 */
import { forwardRef, useState } from 'react';

const Eye = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
const EyeOff = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.6 3.5M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /><path d="m3 3 18 18" /></svg>;

export const PasswordInput = forwardRef(function PasswordInput({ className = '', thing = 'password', ...props }, ref) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input ref={ref} {...props} type={shown ? 'text' : 'password'} className={`${className} pr-12 cs-secret-input`} />
      {/* Always shown, 44px to press, in a readable colour, outlined in high-contrast mode. */}
      <button
        type="button" onClick={() => setShown((s) => !s)}
        aria-label={shown ? `Hide ${thing}` : `Show ${thing}`} aria-pressed={shown}
        className="absolute right-0 top-1/2 -translate-y-1/2 h-11 w-11 grid place-items-center rounded-lg border-0 bg-transparent text-[var(--text-secondary)] cursor-pointer
          hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]
          forced-colors:border forced-colors:border-[ButtonText] forced-colors:text-[ButtonText]"
      >
        {shown ? <EyeOff /> : <Eye />}
      </button>
    </div>
  );
});
