/** Beebi's face: a little bee-bot, round head with two antennae, a striped band and friendly eyes. */
export function BeebiIcon({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <path d="M17 11 13 4" stroke="#1E1850" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M31 11 35 4" stroke="#1E1850" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="12.5" cy="3.8" r="2.6" fill="#FBBF24" />
      <circle cx="35.5" cy="3.8" r="2.6" fill="#FBBF24" />
      <ellipse cx="7" cy="22" rx="5" ry="7" fill="#C7D2FE" opacity="0.9" />
      <ellipse cx="41" cy="22" rx="5" ry="7" fill="#C7D2FE" opacity="0.9" />
      <rect x="8" y="10" width="32" height="32" rx="14" fill="#FBBF24" />
      <path d="M8.6 31h30.8" stroke="#1E1850" strokeWidth="4" />
      <rect x="13" y="16" width="22" height="12" rx="6" fill="#1E1850" />
      <circle cx="19.5" cy="22" r="2.6" fill="#fff" />
      <circle cx="28.5" cy="22" r="2.6" fill="#fff" />
      <path d="M20 36.5c2.5 2 5.5 2 8 0" stroke="#1E1850" strokeWidth="2" strokeLinecap="round" fill="none" />
    </svg>
  );
}
