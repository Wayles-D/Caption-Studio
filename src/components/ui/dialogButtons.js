/**
 * The buttons at the foot of every dialog (ConfirmDialog, Export, Export
 * progress, Paste edits): one look and one size, the large control size
 * (h-ctl-lg, 40px; 44px on touch screens; see tailwind.css "CONTROL SIZES").
 * A dialog's answer is the most important thing on screen, so its buttons are
 * the biggest in the app.
 */
const DIALOG_BTN = `h-ctl-lg min-w-24 px-5 rounded-lg text-[14px] font-semibold cursor-pointer inline-flex items-center justify-center gap-2
  transition-[background-color,transform] duration-[var(--dur-fast)] active:scale-[0.98] disabled:opacity-60 disabled:cursor-default
  outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-color)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-raised)]`;

/** The main answer (Export, Save, Confirm). */
export const DIALOG_PRIMARY = `${DIALOG_BTN} border-0 bg-[var(--accent-gradient)] text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)] shadow-[var(--shadow-glow)]`;
/** The other answer (Cancel, Keep, Close). */
export const DIALOG_SECONDARY = `${DIALOG_BTN} border border-[var(--border-color)] bg-transparent text-[var(--text-primary)] hover:bg-[var(--bg-hover)]`;
/** An answer that destroys something (Delete). Fixed red with white text: readable in both themes. */
export const DIALOG_DANGER = `${DIALOG_BTN} border-0 bg-[#dc2626] text-white hover:bg-[#b91c1c]`;
