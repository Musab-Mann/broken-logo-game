import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import confetti from 'canvas-confetti';
import type { GameState } from './types';

export const socket = io({ autoConnect: false });

let offset = 0; // serverTime - localTime, refreshed on every state message
export const serverNow = () => Date.now() + offset;

export function remainingMs(s: GameState): number {
  return s.paused ? Math.max(0, s.endsAt - s.serverTime) : Math.max(0, s.endsAt - serverNow());
}

export function useGameState(): GameState | null {
  const [s, setS] = useState<GameState | null>(null);
  useEffect(() => {
    const h = (st: GameState) => { offset = st.serverTime - Date.now(); setS(st); };
    socket.on('state', h);
    return () => { socket.off('state', h); };
  }, []);
  return s;
}

export function useTick(ms = 100) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

export function fireConfetti(ms = 7000) {
  const end = Date.now() + ms;
  const colors = ['#38bdf8', '#8b5cf6', '#f472b6', '#facc15', '#34d399'];
  (function frame() {
    confetti({ particleCount: 6, angle: 60, spread: 70, origin: { x: 0, y: 0.85 }, colors });
    confetti({ particleCount: 6, angle: 120, spread: 70, origin: { x: 1, y: 0.85 }, colors });
    if (Date.now() < end) requestAnimationFrame(frame);
  })();
}

export const LETTERS = ['A', 'B', 'C', 'D'];
export const OPT_GRADIENTS = [
  'from-sky-500 to-blue-700', 'from-violet-500 to-purple-800',
  'from-cyan-500 to-teal-700', 'from-fuchsia-500 to-pink-700',
];
export const medal = (rank: number) => (rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : '');

// ---- host key (public deployments) ----
export const getHostKey = () => sessionStorage.getItem('btl_hostkey') ?? '';
export const setHostKey = (k: string) => sessionStorage.setItem('btl_hostkey', k);
export const withKey = (url: string) => {
  const k = getHostKey();
  return k ? `${url}${url.includes('?') ? '&' : '?'}k=${encodeURIComponent(k)}` : url;
};
