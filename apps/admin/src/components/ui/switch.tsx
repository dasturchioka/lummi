import * as React from 'react';
import { cn } from '@/lib/utils';

/*
 * A two-state switch: Graphite when on, the Milk Field when off, a Milk thumb. No shadow, a 44 px
 * touch target around the 40 × 24 track, the label supplied by the caller (aria-label).
 */
export interface SwitchProps extends Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'onChange' | 'role' | 'aria-checked'
> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

export function Switch({ checked, onCheckedChange, className, disabled, ...rest }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'group relative inline-flex h-11 w-12 shrink-0 items-center justify-center rounded-button',
        'disabled:cursor-progress disabled:opacity-60',
        className,
      )}
      {...rest}
    >
      <span
        aria-hidden
        className={cn(
          'flex h-6 w-10 items-center rounded-full px-0.5 transition-colors duration-150 ease-out',
          checked ? 'bg-primary' : 'bg-field shadow-[inset_0_0_0_1px_var(--hairline-strong)]',
        )}
      >
        <span
          className={cn(
            'size-5 rounded-full transition-transform duration-150 ease-out',
            checked ? 'translate-x-4 bg-primary-foreground' : 'translate-x-0 bg-muted-foreground',
          )}
        />
      </span>
    </button>
  );
}
