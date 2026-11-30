/**
 * A FORM'S FIELDS (V2.8.8): values, and their errors checked as you go —
 * when you leave a field, then live while its error shows — so an invalid
 * form is never sent (handleSubmit checks everything first and moves to the
 * first problem). Rules come from src/lib/validation.js.
 *
 * DRAFTS: `draftKey` keeps what was typed in the fields listed in
 * `draftFields` (never a password) in this browser for 30 days, so a refresh
 * or a lost connection loses nothing; `clearDraft` after a successful send,
 * or from the form's "Start over".
 */
import { useCallback, useRef, useState } from 'react';

const DRAFT_DAYS = 30;
const storageKey = (key) => `bhynd-draft:${key}`;

function readDraft(key) {
  if (!key) return null;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(key)) || 'null');
    if (!saved || Date.now() - saved.savedAt > DRAFT_DAYS * 86400000) { localStorage.removeItem(storageKey(key)); return null; }
    return saved.values || null;
  } catch { return null; }
}
function writeDraft(key, fields, values) {
  if (!key) return;
  try {
    const kept = Object.fromEntries(fields.map((f) => [f, values[f]]).filter(([, v]) => v !== '' && v != null && v !== false));
    if (Object.keys(kept).length) localStorage.setItem(storageKey(key), JSON.stringify({ savedAt: Date.now(), values: kept }));
    else localStorage.removeItem(storageKey(key));
  } catch { /* storage blocked: the form still works, it just isn't remembered */ }
}

export function useForm({ initial, rules, draftKey = null, draftFields = [] }) {
  const [values, setValues] = useState(() => {
    const draft = readDraft(draftKey);
    const restored = draft ? Object.fromEntries(Object.entries(draft).filter(([k]) => draftFields.includes(k))) : {};
    return { ...initial, ...restored };
  });
  const [touched, setTouched] = useState({});
  const [hasDraft, setHasDraft] = useState(() => !!readDraft(draftKey));
  const refs = useRef({});

  const errorFor = useCallback((name, all) => (rules[name] ? rules[name](all[name], all) : null), [rules]);

  const setValue = useCallback((name, value) => {
    setValues((prev) => {
      const next = { ...prev, [name]: value };
      if (draftKey && draftFields.includes(name)) {
        writeDraft(draftKey, draftFields, next);
        setHasDraft(draftFields.some((f) => next[f]));
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  const errors = Object.fromEntries(Object.keys(rules).map((name) => [name, touched[name] ? errorFor(name, values) : null]));

  /** Everything an input needs: value, change, blur (shows its error), and its accessible error link. */
  const field = (name, { type = 'text' } = {}) => ({
    id: name,
    name,
    ref: (el) => { refs.current[name] = el; },
    ...(type === 'checkbox'
      ? { checked: !!values[name], onChange: (e) => { setValue(name, e.target.checked); setTouched((t) => ({ ...t, [name]: true })); } }
      : { value: values[name] ?? '', onChange: (e) => setValue(name, e.target.value) }),
    // Leaving a field shows its error — except on the way to this form's own
    // submit button: the error appearing would push the button down mid-press,
    // the press would miss it, and the submit (which checks every field) is coming.
    onBlur: (e) => {
      const next = e?.relatedTarget;
      if (next && next.type === 'submit' && next.form && next.form === e.target.form) return;
      setTouched((t) => (t[name] ? t : { ...t, [name]: true }));
    },
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? `${name}-error` : undefined
  });

  /** Checks every field; sends only when all are valid, else shows the problems and goes to the first. */
  const handleSubmit = (onValid) => async (e) => {
    e?.preventDefault?.();
    const all = Object.fromEntries(Object.keys(rules).map((n) => [n, true]));
    setTouched(all);
    const first = Object.keys(rules).find((n) => errorFor(n, values));
    if (first) { refs.current[first]?.focus?.(); return; }
    await onValid(values);
  };

  const clearDraft = () => {
    try { if (draftKey) localStorage.removeItem(storageKey(draftKey)); } catch { /* nothing kept */ }
    setHasDraft(false);
  };
  /** "Start over": the saved answers and the form both emptied. */
  const reset = () => { clearDraft(); setValues(initial); setTouched({}); };

  return { values, errors, field, setValue, handleSubmit, hasDraft, clearDraft, reset };
}
