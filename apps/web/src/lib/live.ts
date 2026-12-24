'use client';

import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { api } from './api';

/** Where browsers reach the API's Socket.IO endpoint (namespace /live). */
export const LIVE_URL = (process.env.NEXT_PUBLIC_LIVE_URL ?? 'http://localhost:4000').replace(/\/$/, '');

export type LiveState = 'off' | 'connecting' | 'live' | 'offline';

let shared: Socket | null = null;
let users = 0;

/** One socket per tab, shared by every component watching a match. */
function acquire(): Socket {
  shared ??= io(`${LIVE_URL}/live`, { transports: ['websocket', 'polling'], reconnectionDelay: 1000, reconnectionDelayMax: 10_000 });
  users++;
  return shared;
}

function release() {
  if (--users === 0 && shared) {
    shared.disconnect();
    shared = null;
  }
}

/**
 * Live updates for a match. Calls `onUpdate(reason)` whenever the match changes, and once after every (re)connect so the
 * viewer catches up on anything missed while offline. The update carries no score: callers refetch it, with the
 * viewer's own permissions.
 */
export function useLiveMatch(matchId: string, enabled: boolean, onUpdate: (reason: string) => void): LiveState {
  const [state, setState] = useState<LiveState>('off');
  const callback = useRef(onUpdate);
  callback.current = onUpdate;

  useEffect(() => {
    if (!enabled || !matchId) {
      setState('off');
      return;
    }
    const socket = acquire();
    let active = true;

    const join = async () => {
      setState('connecting');
      try {
        const { ticket } = await api<{ ticket: string }>(`matches/${matchId}/live-ticket`, { method: 'POST' });
        const ack = (await socket.timeout(5000).emitWithAck('match:join', { ticket })) as { ok: boolean };
        if (!active) return;
        setState(ack.ok ? 'live' : 'offline');
        callback.current('reconnect'); // catch up
      } catch {
        if (active) setState('offline');
      }
    };
    const onUpdateEvent = (u: { matchId: string; reason: string }) => {
      if (u.matchId === matchId) callback.current(u.reason);
    };
    const onDisconnect = () => active && setState('offline');

    socket.on('connect', join);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onDisconnect);
    socket.on('match:update', onUpdateEvent);
    if (socket.connected) void join();
    else setState('connecting');

    return () => {
      active = false;
      socket.off('connect', join);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onDisconnect);
      socket.off('match:update', onUpdateEvent);
      if (socket.connected) socket.emit('match:leave', { matchId });
      release();
    };
  }, [matchId, enabled]);

  return state;
}
