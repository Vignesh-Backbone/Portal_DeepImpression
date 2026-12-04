/** A thin bar on the staging site so nobody mistakes it for the live portal. Renders nothing elsewhere. */
export function StagingBanner() {
  const staging = process.env.NEXT_PUBLIC_ENV === 'staging' || process.env.NEXT_PUBLIC_VERCEL_ENV === 'preview';
  if (!staging) return null;
  return (
    <div className="shrink-0 bg-amber-400 px-4 py-1 text-center text-xs font-semibold text-amber-950">
      Staging site: test data only. Emails, Slack and phone alerts are switched off here.
    </div>
  );
}
