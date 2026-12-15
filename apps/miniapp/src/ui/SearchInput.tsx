import { SEARCH_QUERY_MAX } from '@lummi/contracts/constants';
import type { RefObject } from 'react';
import { usePrefs } from '../lib/prefs';
import { CloseIcon, SearchIcon } from './icons';

/** The catalog's search input: the magnifier, the typed text, and «×» once there is something. */
export function SearchInput({
  value,
  onChange,
  inputRef,
  autoFocus,
  onFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  autoFocus?: boolean;
  onFocus?: () => void;
}) {
  const { t } = usePrefs();
  return (
    <label className="relative block min-w-0 flex-1">
      <span className="sr-only">{t.search.label}</span>
      <SearchIcon
        size={18}
        className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted"
      />
      <input
        ref={inputRef}
        type="search"
        inputMode="search"
        enterKeyHint="search"
        autoFocus={autoFocus}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        maxLength={SEARCH_QUERY_MAX}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onFocus}
        placeholder={t.search.placeholder}
        className={`h-12 w-full appearance-none rounded-btn bg-field pl-10 text-base text-ellipsis text-ink placeholder:text-muted [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none ${
          value !== '' ? 'pr-12' : 'pr-3.5'
        }`}
      />
      {value !== '' ? (
        <button
          type="button"
          aria-label={t.search.clear}
          // Keep the focus (and the keyboard) in the field: the button is gone after the tap.
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            onChange('');
            inputRef.current?.focus();
          }}
          className="absolute top-0 right-0 grid size-12 place-items-center rounded-btn text-muted transition-[color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:text-ink active:scale-95"
        >
          <CloseIcon size={18} />
        </button>
      ) : null}
    </label>
  );
}
