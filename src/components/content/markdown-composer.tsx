"use client";

import { useTranslations } from "next-intl";
import { useRef, useState, useTransition, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { BoldIcon, ImageIcon, ItalicIcon, LinkIcon, QuoteIcon } from "@/components/ui/icons";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { MAX_COMMENT_BODY_BYTES, utf8Length } from "@/domain/comment/comment-operation";
import { previewBody } from "@/domain/content/content.actions";
import { applyMarkdownFormat, type MarkdownFormat } from "@/lib/markdown-format";

import { RenderedBody } from "./rendered-body";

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
};



const TOOLS: { format: MarkdownFormat; icon: typeof BoldIcon }[] = [
  { format: "bold", icon: BoldIcon },
  { format: "italic", icon: ItalicIcon },
  { format: "link", icon: LinkIcon },
  { format: "quote", icon: QuoteIcon },
  { format: "image", icon: ImageIcon },
];

/** The counter shows from this share of the limit on. */
const COUNTER_FROM = 0.8;

/**
 * The shared markdown composer core (comments and posts; snaps later): a toolbar (bold,
 * italic, link, quote, image by URL), Write / Preview (the preview is rendered by THE content
 * renderer on the server, exactly as the thread will show it), the size limit, and submit state.
 * Controlled: the parent owns the text (`useDraft`), the login gate and what submit does.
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
}: MarkdownComposerProps) {
  const t = useTranslations("Composer");
  const field = useRef<HTMLTextAreaElement>(null);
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
    if (characterLimit && tooManyCharacters) return t("tooLongCharacters", { max: characterLimit.max });
    if (bytes > maxBytes) return t("tooLong", { max: maxBytes });
    if (characterLimit) return t("counterCharacters", { used: characters, max: characterLimit.max });
    return bytes >= maxBytes * COUNTER_FROM ? t("counter", { used: bytes, max: maxBytes }) : t("markdownHint");
  };

  const submit = () => {
    if (empty || tooLong || pending) return;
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
          </div>
        ) : null}
      </div>
      {tab === "write" ? (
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
          rows={3}
          size={variant === "post" ? "lg" : "md"}
        />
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
        <p className={`text-xs ${tooLong || error ? "text-destructive" : "text-muted-foreground"}`} role={error || tooLong ? "alert" : undefined}>
          {error ?? sizeNote()}
        </p>
        <div className="ml-auto flex gap-2">
          {onCancel ? (
            <Button variant="ghost" size={variant === "post" ? "md" : "sm"} onClick={onCancel} disabled={pending}>
              {t("cancel")}
            </Button>
          ) : null}
          <Button variant="primary" size={variant === "post" ? "md" : "sm"} onClick={submit} loading={pending} disabled={empty || tooLong}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
