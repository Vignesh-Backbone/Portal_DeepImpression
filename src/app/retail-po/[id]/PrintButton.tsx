'use client';

export function PrintButton() {
  return <button onClick={() => window.print()} className="rounded-lg bg-violet-700 px-4 py-2 text-sm font-medium text-white">Print / save as PDF</button>;
}
