'use client';

/** A brand's logo (from its client's logo), or its initials on a tint when there is none. */
import { useQuery } from '@tanstack/react-query';
import { logoFor, type LogoClient } from '@/lib/brandLogoMatch';
import { cn } from '@/lib/utils';

export function useClientLogos() {
  return useQuery({ queryKey: ['client-logos'], staleTime: 5 * 60_000, queryFn: async (): Promise<LogoClient[]> => { const r = await fetch('/api/clients/logos'); return r.ok ? (await r.json()).data : []; } });
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';

export function BrandLogo({ name, clientId, size = 28, className }: { name: string; clientId?: string | null; size?: number; className?: string }) {
  const { data } = useClientLogos();
  const url = data ? logoFor(data, { name, clientId }) : null;
  const box = cn('inline-flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-gray-200 bg-white dark:border-white/10', className);
  if (url) return <span className={box} style={{ width: size, height: size }}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={url} alt={`${name} logo`} className="h-full w-full object-contain p-0.5" /></span>;
  return <span className={cn(box, 'bg-violet-50 text-[10px] font-semibold text-violet-700 dark:bg-white/5 dark:text-violet-200')} style={{ width: size, height: size }} aria-hidden>{initials(name)}</span>;
}
