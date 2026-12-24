'use client';

import type { AdminAreaRef, StateRef } from '@mvc/shared-types';
import { useEffect, useState } from 'react';
import { api } from './api';

let cache: StateRef[] | null = null;

export function useStates(): StateRef[] {
  const [states, setStates] = useState<StateRef[]>(cache ?? []);
  useEffect(() => {
    if (cache) return;
    api<StateRef[]>('reference/states')
      .then((s) => {
        cache = s;
        setStates(s);
      })
      .catch(() => undefined);
  }, []);
  return states;
}

const areaCache = new Map<string, AdminAreaRef[]>();

/** Loads an LGD list (districts of a state, mandals of a district); `null` path means nothing to load yet. */
function useAdminAreas(path: string | null): { items: AdminAreaRef[]; loading: boolean } {
  const [state, setState] = useState<{ path: string | null; items: AdminAreaRef[] }>({ path: null, items: [] });
  useEffect(() => {
    if (!path || areaCache.has(path)) return;
    let current = true;
    api<AdminAreaRef[]>(path)
      .then((items) => {
        areaCache.set(path, items);
        if (current) setState({ path, items });
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [path]);
  if (!path) return { items: [], loading: false };
  const cached = areaCache.get(path);
  if (cached) return { items: cached, loading: false };
  return { items: state.path === path ? state.items : [], loading: state.path !== path };
}

export const useDistricts = (stateCode: string) => useAdminAreas(stateCode ? `reference/states/${stateCode}/districts` : null);
export const useMandals = (districtCode: string) => useAdminAreas(districtCode ? `reference/districts/${districtCode}/mandals` : null);
