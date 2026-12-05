import type { MetadataRoute } from 'next';

/** Makes the portal installable ("Add to Home Screen" / "Install app"). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Backbone Dungeon',
    short_name: 'Backbone',
    description: 'Attendance, leave, tasks and more for the Backbone Dungeon team.',
    id: '/',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    background_color: '#0b0817',
    theme_color: '#2B246D',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Task Board', url: '/tasks', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'My Time', url: '/attendance', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Time Off', url: '/attendance/leaves', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
    ],
  };
}
