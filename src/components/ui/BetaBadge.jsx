/**
 * "Beta": a feature that works and is still being built (Motion Studio,
 * V2.9.33). One badge for every place the feature appears. It is decoration
 * for the eye (aria-hidden): the button it sits on keeps its own name, and
 * says "beta" in its title instead, so tools are still found by their name.
 */
export function BetaBadge({ className = '' }) {
  return (
    <span
      aria-hidden="true"
      className={`cs-beta inline-flex items-center h-[18px] px-1.5 rounded-full border border-[var(--accent-color)] text-[var(--accent-wash-text)] bg-[var(--accent-wash-bg)] text-[11px] font-semibold leading-none tracking-[0.02em] shrink-0 ${className}`}
    >
      Beta
    </span>
  );
}
