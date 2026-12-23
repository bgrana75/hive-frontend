"use client";

import { useTranslations } from "next-intl";
import { useRef, useState, useTransition, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { FilePicker } from "@/components/ui/file-picker";
import { BoldIcon, ImageIcon, ItalicIcon, LinkIcon, QuoteIcon } from "@/components/ui/icons";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { MAX_COMMENT_BODY_BYTES, utf8Length } from "@/domain/comment/comment-operation";
import { previewBody } from "@/domain/content/content.actions";
import { IMAGE_FILE_ACCEPT, MAX_UPLOAD_BYTES, type ImageUploadResult } from "@/domain/media/image-upload";
import { applyMarkdownFormat, type MarkdownFormat } from "@/lib/markdown-format";

import { RenderedBody } from "./rendered-body";
import { filesOf, useImageUpload } from "./use-image-upload";

export type MarkdownComposerProps = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  submitLabel: string;
  placeholder: string;
  /** Accessible name of the text field. */
  label: string;
  /** The text field's id, for a visible label outside the composer. */
  id?: string;
  /** True while posting: the field and buttons are locked. */
  pending?: boolean;
  /** A message under the field (a refused post); cleared by the parent. */
  error?: string | null;
  autoFocus?: boolean;
  maxBytes?: number;
  /** A comment (3 rows, comment typography) or a post (a tall field, the post page's typography in the preview). */
  variant?: "comment" | "post";
  /** Fields shown between the text and the submit row (a post's tags). */
  beforeActions?: ReactNode;
  /**
   * A limit in characters on top of the byte limit (snaps): `measure` counts the text, and the
   * counter "used / max" shows all the time. Over the limit, posting is refused.
   */
  characterLimit?: { max: number; measure: (text: string) => number };
  /** The upload call (tests and /dev/ui pass a stand-in); the real upload route by default. */
  uploadImage?: (file: File) => Promise<ImageUploadResult>;
};

const TOOLS: { format: MarkdownFormat; icon: typeof BoldIcon }[] = [
  { format: "bold", icon: BoldIcon },
  { format: "italic", icon: ItalicIcon },
  { format: "link", icon: LinkIcon },
  { format: "quote", icon: QuoteIcon },
];

/** The counter shows from this share of the limit on. */
const COUNTER_FROM = 0.8;

/**
 * The shared markdown composer core (comments, posts and snaps): a toolbar (bold, italic, link,
 * quote, upload an image), Write / Preview (the preview is rendered by THE content renderer on the
 * server, exactly as the thread will show it), the size limit, and submit state. Images upload from
 * the toolbar, by pasting or by dropping files on the field (`useImageUpload`; logged out, the login
 * dialog opens); a pasted image link works as before. Controlled: the parent owns the text
 * (`useDraft`), the login gate and what submit does.
 */
export function MarkdownComposer({
  value,
  onChange,
  onSubmit,
  onCancel,
  submitLabel,
  placeholder,
  label,
  id,
  pending = false,
  error = null,
  autoFocus = false,
  maxBytes = MAX_COMMENT_BODY_BYTES,
  variant = "comment",
  beforeActions = null,
  characterLimit,
  uploadImage,
}: MarkdownComposerProps) {
  const t = useTranslations("Composer");
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const images = useImageUpload({ value, onChange, field, upload: uploadImage });
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [preview, setPreview] = useState<{ body: string; html: string | null } | null>(null);
  const [loadingPreview, startPreview] = useTransition();
  const bytes = utf8Length(value);
  const characters = characterLimit ? characterLimit.measure(value) : 0;
  const tooManyCharacters = characterLimit !== undefined && characters > characterLimit.max;
  const tooLong = bytes > maxBytes || tooManyCharacters;
  const empty = value.trim() === "";

  const format = (kind: MarkdownFormat) => {
    const element = field.current;
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    const edit = applyMarkdownFormat(value, start, end, kind, { text: t("placeholderText"), url: "https://" });
    onChange(edit.text);
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(edit.selectionStart, edit.selectionEnd);
    });
  };

  const showPreview = () => {
    setTab("preview");
    if (preview?.body === value || empty) return;
    startPreview(async () => {
      const result = await previewBody(value, variant);
      setPreview({ body: value, html: result.success && result.data ? result.data.html : null });
    });
  };

  /** What the line under the field says when there is no error: the limit reached, a counter, or the hint. */
  const sizeNote = () => {
    if (images.uploading > 0) return t("upload.inProgress", { count: images.uploading });
    if (characterLimit && tooManyCharacters) return t("tooLongCharacters", { max: characterLimit.max });
    if (bytes > maxBytes) return t("tooLong", { max: maxBytes });
    if (characterLimit) return t("counterCharacters", { used: characters, max: characterLimit.max });
    return bytes >= maxBytes * COUNTER_FROM ? t("counter", { used: bytes, max: maxBytes }) : t("markdownHint");
  };

  const uploadError = images.error ? t(`upload.errors.${images.error}`, { max: MAX_UPLOAD_BYTES / 1_000_000 }) : null;
  const note = error ?? uploadError;

  const submit = () => {
    if (empty || tooLong || pending || images.uploading > 0) return;
    onSubmit();
  };

  return (
    <div className="flex flex-col gap-2" data-slot="markdown-composer">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={tab} onValueChange={(next) => (next === "preview" ? showPreview() : setTab("write"))}>
          <TabsList aria-label={t("mode")}>
            <TabsTrigger value="write" size="sm">
              {t("write")}
            </TabsTrigger>
            <TabsTrigger value="preview" size="sm">
              {t("preview")}
            </TabsTrigger>
          </TabsList>
        </Tabs>
        {tab === "write" ? (
          <div role="toolbar" aria-label={t("toolbar")} className="flex items-center gap-0.5">
            {TOOLS.map(({ format: kind, icon: Icon }) => (
              <Button key={kind} variant="ghost" size="icon-sm" label={t(`tools.${kind}`)} disabled={pending} onClick={() => format(kind)}>
                <Icon />
              </Button>
            ))}
            <Button variant="ghost" size="icon-sm" label={t("tools.uploadImage")} disabled={pending} onClick={() => images.whenLoggedIn(() => picker.current?.click())}>
              <ImageIcon />
            </Button>
            <FilePicker ref={picker} accept={IMAGE_FILE_ACCEPT} multiple onFiles={images.uploadFiles} />
          </div>
        ) : null}
      </div>
      {tab === "write" ? (
        <div
          className={dragging ? "rounded-lg outline-2 outline-offset-2 outline-ring" : undefined}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes("Files") || pending) return;
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            setDragging(false);
            const files = filesOf(event.dataTransfer);
            if (files.length === 0 || pending) return;
            event.preventDefault();
            images.uploadFiles(files);
          }}
        >
        <Textarea
          ref={field}
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              submit();
            }
          }}
          placeholder={placeholder}
          aria-label={label}
          aria-invalid={tooLong || Boolean(error) || undefined}
          readOnly={pending}
          autoFocus={autoFocus}
          onBlur={images.rememberCaret}
          onPaste={(event) => {
            const files = filesOf(event.clipboardData);
            if (files.length === 0 || pending) return;
            event.preventDefault();
            images.uploadFiles(files);
          }}
          rows={3}
          size={variant === "post" ? "lg" : "md"}
        />
        </div>
      ) : (
        <div
          className={`rounded-lg border border-border px-3.5 py-3 ${variant === "post" ? "min-h-80" : "min-h-20"}`}
          aria-live="polite"
          aria-busy={loadingPreview || undefined}
        >
          {empty ? (
            <p className="text-sm text-muted-foreground">{t("previewEmpty")}</p>
          ) : loadingPreview || preview?.body !== value ? (
            <p className="text-sm text-muted-foreground">{t("previewLoading")}</p>
          ) : preview.html !== null ? (
            <RenderedBody html={preview.html} variant={variant} />
          ) : (
            <p className="text-sm text-destructive">{t("previewError")}</p>
          )}
        </div>
      )}
      {beforeActions}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`text-xs ${tooLong || note ? "text-destructive" : "text-muted-foreground"}`} role={note || tooLong ? "alert" : undefined}>
          {note ?? sizeNote()}
        </p>
        <div className="ml-auto flex gap-2">
          {onCancel ? (
            <Button variant="ghost" size={variant === "post" ? "md" : "sm"} onClick={onCancel} disabled={pending}>
              {t("cancel")}
            </Button>
          ) : null}
          <Button variant="primary" size={variant === "post" ? "md" : "sm"} onClick={submit} loading={pending} disabled={empty || tooLong || images.uploading > 0}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
