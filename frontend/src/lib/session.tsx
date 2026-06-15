import { useQuery, useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ApiError, api, whenSignedOut } from './api.ts';
import { clinicNow, dayOf } from './time.ts';
import type { Meta, User } from './types.ts';

export const useMe = () =>
  useQuery({
    queryKey: ['me'],
    queryFn: () =>
      api.get<User>('/auth/me').catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }),
    staleTime: 60_000,
  });

/**
 * Drops what the previous person loaded. ['me'] itself must stay: screens that remain open, such as the booking flow,
 * are watching it, and would never hear about the new user if it were replaced.
 */
function changeUser(client: QueryClient, user: User | null) {
  const isPublic = (key: QueryKey) => key[0] === 'me' || key[0] === 'meta' || (key[0] === 'doctors' && key[2] !== 'own');
  client.setQueryData(['me'], user);
  client.removeQueries({ predicate: (q) => !isPublic(q.queryKey) });
  void client.invalidateQueries({ queryKey: ['doctors'] });
}

export function useAuthActions() {
  const client = useQueryClient();
  return {
    enter: (user: User) => changeUser(client, user),
    forget: () => changeUser(client, null),
    leave: async () => {
      await api.post('/auth/logout');
      changeUser(client, null);
    },
    refresh: () => client.invalidateQueries({ queryKey: ['me'] }),
  };
}

/** When the server says the session is over, forget the private data that is still on screen. */
export function useSessionExpiry() {
  const client = useQueryClient();
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    whenSignedOut(() => {
      if (client.getQueryData(['me'])) setExpired(true);
      changeUser(client, null);
    });
  }, [client]);
  return { expired, dismiss: () => setExpired(false) };
}

const META: Meta = { utcOffset: '+05:30', passwordResetByEmail: false };
export const useMeta = (): Meta =>
  useQuery({ queryKey: ['meta'], queryFn: () => api.get<Meta>('/meta'), staleTime: 5 * 60_000 }).data ?? META;

/** The clinic's current wall-clock minute. Keeps "today" and "past" right on a page left open overnight. */
export function useNow() {
  const { utcOffset } = useMeta();
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
  const now = clinicNow(utcOffset);
  return { now, today: dayOf(now), utcOffset };
}

/** True once something has been going on for longer than `ms`. */
export function useSlow(active: boolean, ms: number) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setSlow(true), ms);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [active, ms]);
  return active && slow;
}

const subscribe = (changed: () => void) => {
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
};
export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine);

export const homeFor = (user: User) => ({ patient: '/doctors', doctor: '/practice', admin: '/admin' })[user.role];
/** Only paths inside this app: a crafted ?next= must not send people to another site after signing in. */
export const safeNext = (next: string | null) => (next && /^\/(?![/\\])/.test(next) ? next : null);
