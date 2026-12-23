'use client';

import { useState } from 'react';

/** State seeded by a server prop that follows it when a refresh brings a new one. */
export function useSyncedState<T>(prop: T) {
  const [state, setState] = useState(prop);
  const [seen, setSeen] = useState(prop);
  if (seen !== prop) {
    setSeen(prop);
    setState(prop);
  }
  return [state, setState] as const;
}
