"use client";

import { TagsField } from "@/components/ui/tags-field";
/** Filters select only existing tags; the shared input also supports tag creation in Log entry. */
import { normalizeTag } from "@/lib/journal";

export function HashtagFilter({
  value,
  onChange,
  tags,
}: {
  value: string[];
  onChange: (value: string[]) => void;
  tags: string[];
}) {
  return (
    <TagsField
      normalizeTag={normalizeTag}
      value={value}
      onChange={onChange}
      tags={tags}
      inlineLabel
    />
  );
}
