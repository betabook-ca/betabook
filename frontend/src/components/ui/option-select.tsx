"use client";

import { Label, ListBox, Select } from "@heroui/react";

import { FIELD_HEIGHT_CLASS } from "./field";

export type SelectOption<V extends string> = { value: V; label: string };

/** A dropdown over a fixed list of value/label pairs — HeroUI's Select in
 * the same trigger/popover shape the send form's grade picker uses, so a
 * dropdown in the import wizard looks like one anywhere else. Native
 * `<select>` was the alternative, and its browser-drawn arrow sits flush
 * against the field's edge. */
export function OptionSelect<V extends string>({
  ariaLabel,
  showLabel = false,
  isRequired,
  isDisabled,
  value,
  onChange,
  options,
  className,
}: {
  ariaLabel: string;
  showLabel?: boolean;
  isRequired?: boolean;
  isDisabled?: boolean;
  value: V;
  onChange: (value: V) => void;
  options: readonly SelectOption<V>[];
  className?: string;
}) {
  return (
    <div className={className}>
      <Select
        aria-label={showLabel ? undefined : ariaLabel}
        isRequired={isRequired}
        isDisabled={isDisabled}
        fullWidth
        selectedKey={value}
        onSelectionChange={(key) => {
          if (key != null) onChange(String(key) as V);
        }}
      >
        {showLabel && <Label isRequired={isRequired}>{ariaLabel}</Label>}
        <Select.Trigger className={`${FIELD_HEIGHT_CLASS} items-center`}>
          <Select.Value className="min-w-0 truncate" />
          <Select.Indicator />
        </Select.Trigger>
        <Select.Popover>
          <ListBox className="max-h-64 overflow-y-auto">
            {options.map((option) => (
              <ListBox.Item key={option.value} id={option.value}>
                {option.label}
              </ListBox.Item>
            ))}
          </ListBox>
        </Select.Popover>
      </Select>
    </div>
  );
}
