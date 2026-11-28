import { Button, Input, Label, TextArea, TextField } from "@heroui/react";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { clsx } from "clsx";
import { Bold, Heading2, Italic, Link, List, SquareCheck, Underline } from "lucide-react";
import { useId, useState } from "react";

import { FieldFeedback, FieldHeader } from "@/components/ui/field-support";
import { MAX_TRIP_NOTES } from "@/lib/trips";

function isLink(url: string) {
  return /^(https?:\/\/|mailto:)/i.test(url) && URL.canParse(url) && !/\s/.test(url);
}

const extensions = [
  StarterKit.configure({
    link: { openOnClick: false, autolink: false, isAllowedUri: isLink, linkOnPaste: false },
  }),
  TaskList.configure({ HTMLAttributes: { class: "list-none" } }),
  TaskItem.configure({ nested: true, HTMLAttributes: { class: "flex items-start gap-2" } }),
  Markdown.configure({ markedOptions: { breaks: true } }),
];

export default function TripNotesEditor({
  initial,
  draft,
  onChange,
  pending,
}: {
  initial: string;
  draft: string;
  onChange: (draft: string) => void;
  pending: boolean;
}) {
  const labelId = useId();
  const [link, setLink] = useState<string | null>(null);
  const [invalidLink, setInvalidLink] = useState(false);
  const hasOtherHtml = /<(?!\/?u>)/.test(initial);
  const editor = useEditor({
    extensions,
    // Markdown HTML can be interpreted as editor markup. Keep such notes in
    // the source field so opening them never interprets or rewrites the HTML.
    content: hasOtherHtml ? "" : initial,
    contentType: "markdown",
    immediatelyRender: false,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-labelledby": labelId,
        class: clsx(
          "max-h-[50dvh] min-h-64 overflow-y-auto rounded-b-lg px-3 py-2",
          "max-md:h-full max-md:max-h-none max-md:min-h-0 max-md:text-base",
          "max-md:[&_:is(h1,h2,h3):not(:first-child)]:mt-3",
          "text-sm leading-relaxed break-words text-foreground outline-none md:focus-visible:status-focused",
          "[&_h1]:text-lg [&_h2]:text-base [&_strong]:font-bold [&>p+p]:mt-2",
          "[&_:is(h1,h2,h3,h4,h5,h6)]:font-semibold",
          "[&_:is(ul,ol)]:pl-5 [&_ol]:list-decimal [&_ul:not([data-type=taskList])]:list-disc",
          "[&_a]:text-accent [&_a]:underline [&_pre]:overflow-x-auto",
          "[&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3",
        ),
      },
    },
    onUpdate: ({ editor }) => onChange(editor.getMarkdown().trimEnd()),
  });
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor?.isActive("bold") ?? false,
      italic: editor?.isActive("italic") ?? false,
      underline: editor?.isActive("underline") ?? false,
      heading: editor?.isActive("heading", { level: 2 }) ?? false,
      list: editor?.isActive("bulletList") ?? false,
      checklist: editor?.isActive("taskList") ?? false,
      link: editor?.isActive("link") ?? false,
    }),
  });
  // Check against the initial document only. If the visual editor cannot
  // round-trip the source, keep the original available as editable Markdown.
  const [supportsVisual, setSupportsVisual] = useState<boolean>();
  if (editor && supportsVisual === undefined) {
    setSupportsVisual(!hasOtherHtml && editor.getMarkdown().trim() === initial.trim());
  }

  const usage = { used: draft.length, limit: MAX_TRIP_NOTES, unit: "characters" };
  if (!editor || supportsVisual === undefined) return null;
  if (!supportsVisual) {
    return (
      <TextField
        className="max-md:min-h-0 max-md:flex-1"
        value={draft}
        onChange={onChange}
        isDisabled={pending}
        maxLength={MAX_TRIP_NOTES}
      >
        <div className={clsx({ "max-md:sr-only": draft.length < MAX_TRIP_NOTES * 0.9 })}>
          <FieldHeader usage={usage}>
            <Label className="max-md:sr-only">Trip notes</Label>
          </FieldHeader>
        </div>
        <TextArea className="max-md:min-h-0 max-md:flex-1 max-md:text-base" rows={14} />
        <FieldFeedback helper="These notes use Markdown that needs the source editor." />
      </TextField>
    );
  }

  const format = [
    {
      label: "Bold",
      Icon: Bold,
      pressed: active?.bold,
      apply: () => editor.chain().focus().toggleBold().run(),
    },
    {
      label: "Italic",
      Icon: Italic,
      pressed: active?.italic,
      apply: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      label: "Underline",
      Icon: Underline,
      pressed: active?.underline,
      apply: () => editor.chain().focus().toggleUnderline().run(),
    },
    {
      label: "Heading",
      Icon: Heading2,
      pressed: active?.heading,
      apply: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      label: "Bulleted list",
      Icon: List,
      pressed: active?.list,
      apply: () => editor.chain().focus().toggleBulletList().run(),
    },
    {
      label: "Checklist",
      Icon: SquareCheck,
      pressed: active?.checklist,
      apply: () => editor.chain().focus().toggleTaskList().run(),
    },
    {
      label: "Link",
      Icon: Link,
      pressed: active?.link,
      apply: () => {
        setInvalidLink(false);
        setLink(String(editor.getAttributes("link").href ?? ""));
      },
    },
  ];

  function applyLink() {
    if (!editor || link === null) return;
    // Destinations are serialized inside Markdown parentheses.
    const href = link
      .trim()
      .replace(
        /[()<>\\]/g,
        (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
      );
    if (!isLink(href)) {
      setInvalidLink(true);
      return;
    }
    const command = editor.chain().focus().extendMarkRange("link");
    if (editor.state.selection.empty && !active?.link) {
      command.insertContent({
        type: "text",
        text: href,
        marks: [{ type: "link", attrs: { href } }],
      });
    } else {
      command.setLink({ href });
    }
    command.run();
    setLink(null);
  }

  return (
    <div className="flex min-h-0 flex-col gap-2 max-md:flex-1">
      <div className={clsx({ "max-md:sr-only": draft.length < MAX_TRIP_NOTES * 0.9 })}>
        <FieldHeader usage={usage}>
          <span id={labelId} className="max-md:sr-only">
            Trip notes
          </span>
        </FieldHeader>
      </div>
      <div className="rounded-lg border border-border bg-surface max-md:flex max-md:min-h-0 max-md:flex-1 max-md:flex-col max-md:focus-within:border-accent">
        <div
          role="group"
          aria-label="Formatting"
          className="grid grid-cols-7 rounded-t-lg border-b border-border bg-surface p-1 max-md:order-2 max-md:shrink-0 max-md:rounded-t-none max-md:rounded-b-lg max-md:border-t max-md:border-b-0 md:flex md:flex-wrap md:gap-1"
        >
          {format.map(({ label, Icon, pressed, apply }) => (
            <Button
              key={label}
              aria-label={label}
              className="max-md:h-11 max-md:w-full max-md:min-w-0 max-md:p-0"
              size="sm"
              variant={pressed ? "secondary" : "ghost"}
              aria-pressed={pressed}
              isDisabled={pending}
              onMouseDown={(event) => event.preventDefault()}
              onPress={apply}
            >
              <Icon
                className={clsx(
                  "size-[18px] shrink-0",
                  Icon === Underline && "[&>path]:origin-[0_4px] [&>path]:scale-y-[1.1]",
                )}
                strokeWidth={label === "Bold" ? 2.5 : 2}
                aria-hidden="true"
              />
              <span className="hidden md:inline">{label}</span>
            </Button>
          ))}
        </div>
        {link !== null && (
          <div className="flex flex-wrap items-end gap-2 border-b border-border p-2 max-md:order-1">
            <TextField
              className="min-w-40 flex-1"
              value={link}
              onChange={(value) => {
                setLink(value);
                setInvalidLink(false);
              }}
              isDisabled={pending}
              isInvalid={invalidLink}
            >
              <Label>Link address</Label>
              <Input
                // oxlint-disable-next-line jsx-a11y/no-autofocus -- The user opened the link field.
                autoFocus
                placeholder="https://"
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    applyLink();
                  }
                }}
              />
              <FieldFeedback
                error={invalidLink ? "Enter an HTTP, HTTPS, or mailto address." : undefined}
              />
            </TextField>
            <Button size="sm" onPress={applyLink} isDisabled={pending}>
              Apply link
            </Button>
            {active?.link && (
              <Button
                size="sm"
                variant="ghost"
                isDisabled={pending}
                onPress={() => {
                  editor.chain().focus().extendMarkRange("link").unsetLink().run();
                  setLink(null);
                }}
              >
                Remove link
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              isDisabled={pending}
              onPress={() => {
                setLink(null);
                editor.commands.focus();
              }}
            >
              Cancel link
            </Button>
          </div>
        )}
        <EditorContent className="max-md:min-h-0 max-md:flex-1" editor={editor} inert={pending} />
      </div>
      {draft.length > MAX_TRIP_NOTES && (
        <p role="alert" className="text-sm text-danger">
          Shorten your notes to save them.
        </p>
      )}
    </div>
  );
}
