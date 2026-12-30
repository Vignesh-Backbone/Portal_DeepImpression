import type { Metadata } from 'next';
import { Snowfall } from '@/components/fun/Snowfall';

export const metadata: Metadata = { title: 'Backbone · Client portal' };

/** The client side has its own plain frame: none of the staff menus, headers or data loaders. */
export default function ClientLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-zinc-100 text-gray-900">{children}{/* Snow: switched off in festiveState() */}<Snowfall /></div>;
}
