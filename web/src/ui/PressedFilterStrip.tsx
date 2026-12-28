import type { Ref } from 'react';

import { HorizontalControlStrip } from './HorizontalControlStrip';
import './pressed-filter-strip.css';

export type PressedFilterOption<Value extends string> = {
  value: Value;
  label: string;
  count?: number;
  buttonRef?: Ref<HTMLButtonElement>;
};

export function PressedFilterStrip<Value extends string>({
  label, options, value, onChange, className,
}: {
  label: string;
  options: readonly PressedFilterOption<Value>[];
  value: Value;
  onChange: (next: Value) => void;
  className?: string;
}) {
  return (
    <HorizontalControlStrip
      activeKey={value}
      label={label}
      role="group"
      className="pressed-filter-strip"
      containerClassName={className}
      moveFocusOnSelectionChange={false}
    >
      {options.map((option) => (
        <button
          key={option.value}
          ref={option.buttonRef}
          type="button"
          aria-pressed={value === option.value}
          aria-label={option.count === undefined ? undefined : `${option.label}, ${option.count} kayıt`}
          onClick={() => { if (value !== option.value) onChange(option.value); }}
        >
          {option.count === undefined ? option.label : `${option.label} · ${option.count}`}
        </button>
      ))}
    </HorizontalControlStrip>
  );
}
