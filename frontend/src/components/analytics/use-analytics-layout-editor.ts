import { useEffect, useId, useRef, useState } from "react";

import { useIsomorphicLayoutEffect } from "@/hooks/use-isomorphic-layout-effect";
import type { ActionResult } from "@/lib/action-result";
import {
  moveAnalyticsItem,
  parseAnalyticsLayout,
  type AnalyticsLayout,
  type AnalyticsItemId,
} from "@/lib/analytics-layout";

function useLayoutEditorFocus(editing: boolean, canCustomize: boolean, startEditing: () => void) {
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const [showFloatingSave, setShowFloatingSave] = useState(false);
  useEffect(() => {
    const button = saveButtonRef.current;
    if (!editing || !canCustomize || !button) return;
    const update = () => setShowFloatingSave(button.getBoundingClientRect().bottom <= 0);
    const observer = new IntersectionObserver(update);
    observer.observe(button);
    // A quick jump can move the button from below to above the viewport
    // without changing its intersection state, so also observe scrolling.
    window.addEventListener("scroll", update, { passive: true, capture: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update, true);
    };
  }, [editing, canCustomize]);
  const editorRef = useRef<HTMLElement>(null);
  const editorHeadingId = useId();
  const focusEditor = useRef(false);
  const openEditor = () => {
    setShowFloatingSave(false);
    focusEditor.current = true;
    startEditing();
  };
  useIsomorphicLayoutEffect(() => {
    if (editing && focusEditor.current) {
      editorRef.current?.focus({ preventScroll: true });
      editorRef.current?.scrollIntoView({ block: "start" });
      focusEditor.current = false;
    }
  }, [editing]);
  return { saveButtonRef, showFloatingSave, editorRef, editorHeadingId, openEditor };
}

export function useAnalyticsLayoutEditor(
  initialLayout: AnalyticsLayout,
  canCustomize: boolean,
  onSave?: (layout: AnalyticsLayout) => Promise<ActionResult>,
) {
  const [layout, setLayout] = useState(initialLayout);
  const [saved, setSaved] = useState(initialLayout);
  const [editing, setEditing] = useState(false);
  const [source, setSource] = useState(initialLayout);
  if (source !== initialLayout) {
    setSource(initialLayout);
    if (!editing && JSON.stringify(initialLayout) !== JSON.stringify(saved)) {
      setLayout(initialLayout);
      setSaved(initialLayout);
    }
  }
  const isEditing = editing && canCustomize;
  const { saveButtonRef, showFloatingSave, editorRef, editorHeadingId, openEditor } =
    useLayoutEditorFocus(editing, canCustomize, () => setEditing(true));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [saveError, setSaveError] = useState("");
  const change = (next: AnalyticsLayout, announcement: string) => {
    if (!canCustomize || saving) return;
    setLayout(next);
    setMessage(announcement);
    setSaveError("");
  };
  const finish = async () => {
    if (!canCustomize || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      const result = await onSave?.(layout);
      if (result && !result.ok) {
        setSaveError(result.error);
        return;
      }
      setSaved(layout);
      setEditing(false);
      setMessage("Dashboard layout saved.");
    } catch {
      setSaveError("Your layout couldn’t be saved. Please try again.");
    } finally {
      setSaving(false);
    }
  };
  const move = (
    group: "cards" | "charts",
    source: AnalyticsItemId,
    target: AnalyticsItemId,
    position: "before" | "after" = "before",
  ) => {
    const order = moveAnalyticsItem<AnalyticsItemId>(layout[group], source, target, position);
    change(parseAnalyticsLayout({ ...layout, [group]: order }), "Layout updated.");
  };
  const hide = (id: AnalyticsItemId) =>
    change(
      {
        ...layout,
        cards: layout.cards.filter((item) => item !== id),
        charts: layout.charts.filter((item) => item !== id),
      },
      "Item hidden. You can add it back while customizing.",
    );
  function cancel() {
    setLayout(saved);
    setEditing(false);
    setSaveError("");
  }
  return {
    saveButtonRef,
    showFloatingSave,
    editorRef,
    editorHeadingId,
    openEditor,
    layout,
    editing,
    isEditing,
    saving,
    message,
    saveError,
    change,
    finish,
    move,
    hide,
    cancel,
  };
}
