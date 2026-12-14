import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, unwrap } from '../../lib/api';
import { useDebounced } from '../search/useDebounced';

const DEBOUNCE_MS = 150;

export interface BuilderSearch {
  text: string;
  onChange: (text: string) => void;
  /** The found slugs, best first; undefined while the list is not narrowed. */
  found?: string[];
  /** The list on screen still answers an earlier text. */
  stale: boolean;
  /** Nothing came back for this text: offer a retry. */
  onRetry?: () => void;
}

/**
 * The builder's search: the catalog's own (ADR 0019: Cyrillic, aliases, notes, typos), narrowed
 * by the builder to what it offers. The server also decides what is too short to search.
 */
export function useBuilderSearch(): BuilderSearch {
  const [text, setText] = useState('');
  const typed = text.trim();
  const q = useDebounced(typed, DEBOUNCE_MS);
  const query = useQuery({
    queryKey: ['builder-search', q],
    enabled: q !== '' && typed !== '',
    placeholderData: keepPreviousData,
    queryFn: async () => unwrap(await api.catalog.search({ query: { q } }), 200),
  });
  const data = typed === '' || q === '' ? undefined : query.data;
  return {
    text,
    onChange: setText,
    found: !data || data.tooShort ? undefined : data.items.map((i) => i.slug),
    stale: typed !== '' && (q !== typed || query.isFetching),
    onRetry: typed !== '' && query.isError && !data ? () => void query.refetch() : undefined,
  };
}
