'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';

// The existing game screens use browser storage, location and live connection state.
// Load them client-side so Next.js never evaluates those browser APIs during SSR.
const Host = dynamic(() => import('../src/Host'), { ssr: false });
const Player = dynamic(() => import('../src/Player'), { ssr: false });
const Admin = dynamic(() => import('../src/Admin'), { ssr: false });

export default function GameShell() {
  const path = usePathname().replace(/\\/+$/, '');
  if (path === '/host') return <Host />;
  if (path === '/admin') return <Admin />;
  return <Player />;
}
