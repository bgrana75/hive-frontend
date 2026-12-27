"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition, type KeyboardEvent, type ReactNode } from "react";

import { useVideoUploadOffered } from "@/components/auth/session-provider";
import { Button } from "@/components/ui/button";
import { FilePicker } from "@/components/ui/file-picker";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useMediaQuery } from "@/components/ui/use-media-query";
import { MAX_COMMENT_BODY_BYTES, utf8Length } from "@/domain/comment/comment-operation";
import { previewBody } from "@/domain/content/content.actions";
import { bodyImages, wordCount } from "@/domain/content/content";
import { expectedReadingMs } from "@/domain/interest-profile/interest-profile";
import { IMAGE_FILE_ACCEPT, MAX_UPLOAD_BYTES, type ImageUploadResult } from "@/domain/media/image-upload";
import { VIDEO_FILE_ACCEPT } from "@/domain/media/video-upload";
import {
  applyMarkdownFormat,
  continueList,
  indentListItems,
  insertImage,
  insertLink,
  insertTable,
  linkDialogStart,
  matchesShortcut,
  pasteAsLink,
  type MarkdownFormat,
  type Shortcut,
  type TextEdit,
} from "@/lib/markdown-format";

import { ImageDialog, LinkDialog } from "./composer-dialogs";
import { ComposerToolbar } from "./composer-toolbar";
import { COMPOSER_TOOLS, MENU_FORMAT_SHORTCUTS, TOOL_SETS, type ToolAction, type ToolSet } from "./composer-tools";
import { applyFieldEdit, useApplePlatform } from "./field-edit";
import { RenderedBody } from "./rendered-body";
import { useFragmentSuggestions } from "./fragment-suggestions";
import { filesOf, useImageUpload } from "./use-image-upload";
import type { VideoUploadControl } from "./use-video-upload";
import { VideoUploadRow } from "./video-upload-row";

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
  /**
   * A comment (3 rows, comment typography, the compact tool set) or a post (a tall field, the full
   * tool set, word count and reading time, the post page's typography in the preview, and side by
   * side on wide screens).
   */
  variant?: "comment" | "post";
  /** Fields shown between the text and the submit row (a post's tags). */
  beforeActions?: ReactNode;
  /**
   * A small control in the submit row, just before the buttons (the snap's community chip). It may
   * shrink (truncate) but never pushes the submit button out of the row.
   */
  besideSubmit?: ReactNode;
  /**
   * A limit in characters on top of the byte limit (snaps): `measure` counts the text, and the
   * counter "used / max" shows all the time. Over the limit, posting is refused.
   */
  characterLimit?: { max: number; measure: (text: string) => number };
  /** The upload call (tests and /dev/ui pass a stand-in); the real upload route by default. */
  uploadImage?: (file: File) => Promise<ImageUploadResult>;
  /**
   * The form's video upload (`useVideoUpload`: a Short in the snap composer, a long video in Create
   * post): the Video tool (when the site offers uploads), its progress row under the text, and
   * posting held while it uploads. With an uploaded video the text may be empty (a caption is optional).
   */
  video?: VideoUploadControl | null;
};

/** The counter shows from this share of the limit on. */
const COUNTER_FROM = 0.8;
/** Side by side needs this much screen (the composer then takes the main column and the sidebar's width). */
const SPLIT_QUERY = "(min-width: 1280px)";
/** Side by side, the preview follows the text this long after typing stops (well inside the preview rate limit). */
const LIVE_PREVIEW_DELAY_MS = 1_200;

type Mode = "write" | "preview" | "split";
type Range = [number, number];

/** Every shortcut of a tool set, with what it does (menu formats included). */
function shortcutsOf(set: ToolSet): { shortcut: Shortcut; action: ToolAction }[] {
  return TOOL_SETS[set].flat().flatMap((id): { shortcut: Shortcut; action: ToolAction }[] => {
    const tool = COMPOSER_TOOLS[id];
    if (tool.action.kind === "menu") {
      return tool.action.formats.flatMap((format: MarkdownFormat) => {
        const shortcut = MENU_FORMAT_SHORTCUTS[format];
        return shortcut ? [{ shortcut, action: { kind: "format" as const, format } }] : [];
      });
    }
    return "shortcut" in tool ? [{ shortcut: tool.shortcut, action: tool.action }] : [];
  });
}

/**
 * The shared markdown composer core (comments, posts and snaps): a formatting bar from THE tool
 * config (`composer-tools.ts`: the full set for posts, a compact one for comments and snaps) with
 * keyboard shortcuts, Write / Preview (and side by side for posts on wide screens; the preview is
 * rendered by THE content renderer on the server, exactly as the page will show it), lists that
 * continue on Enter and indent with Tab, a pasted address over selected text becomes a link, the
 * size limit and submit state. Every edit goes through the browser's own editing command, so undo
 * and redo keep working. Images upload from the bar, by pasting or by dropping files on the field
 * (`useImageUpload`; logged out, the login dialog opens). Controlled: the parent owns the text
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
  besideSubmit = null,
  characterLimit,
  uploadImage,
  video = null,
}: MarkdownComposerProps) {
  const t = useTranslations("Composer");
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const videoPicker = useRef<HTMLInputElement>(null);
  const videoOffered = useVideoUploadOffered() && video !== null;
  // One upload at a time: the tool rests while a video is being checked, sent, or attached.
  const videoInUse = video !== null && video.state.phase !== "idle" && video.state.phase !== "failed";
  const previewPane = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const images = useImageUpload({ value, onChange, field, upload: uploadImage });
  const mac = useApplePlatform();
  const wide = useMediaQuery(SPLIT_QUERY);
  const set: ToolSet = variant === "post" ? "full" : "compact";
  const [requestedMode, setMode] = useState<Mode>("write");
  const canSplit = variant === "post" && wide;
  const mode: Mode = requestedMode === "split" && !canSplit ? "write" : requestedMode;
  const preview = useBodyPreview(value, variant, mode === "split");
  // An open dialog and the selection it will replace (the field loses focus while it is open).
  const [dialog, setDialog] = useState<{ kind: "link" | "image"; range: Range; opened: number } | null>(null);
  const bytes = utf8Length(value);
  const characters = characterLimit ? characterLimit.measure(value) : 0;
  const tooManyCharacters = characterLimit !== undefined && characters > characterLimit.max;
  const tooLong = bytes > maxBytes || tooManyCharacters;
  const blank = value.trim() === "";
  // An uploaded video may go without a caption; a video still uploading, or failed, holds posting.
  const empty = blank && !video?.attachment;
  const videoHolds = video !== null && (video.busy || video.state.phase === "failed");

  const selection = (): Range => {
    const element = field.current;
    return [element?.selectionStart ?? value.length, element?.selectionEnd ?? value.length];
  };
  const apply = (edit: TextEdit) => applyFieldEdit(field.current, value, edit, onChange);
  const suggestions = useFragmentSuggestions({ value, field, apply });
  const applyAt = (range: Range, make: (text: string, start: number, end: number) => TextEdit) => apply(make(value, range[0], range[1]));

  const run = (action: ToolAction) => {
    if (pending) return;
    const range = selection();
    switch (action.kind) {
      case "format":
        return applyAt(range, (text, start, end) => applyMarkdownFormat(text, start, end, action.format));
      case "table":
        return applyAt(range, (text, start, end) => insertTable(text, start, end, [t("tableColumn", { number: 1 }), t("tableColumn", { number: 2 })]));
      case "link":
      case "image":
        images.rememberCaret();
        return setDialog({ kind: action.kind, range, opened: Date.now() });
      case "upload":
        return images.whenLoggedIn(() => picker.current?.click());
      case "video":
        return video?.whenLoggedIn(() => videoPicker.current?.click());
      case "menu":
        return undefined;
    }
  };

  const shortcuts = shortcutsOf(set);
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || pending) return;
    // An open suggestion list takes its keys first; closed, it takes none.
    if (suggestions.onKeyDown(event)) return;
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      submit();
      return;
    }
    const match = shortcuts.find(({ shortcut }) => matchesShortcut(event, shortcut, mac));
    if (match) {
      event.preventDefault();
      run(match.action);
      return;
    }
    const plain = !event.metaKey && !event.ctrlKey && !event.altKey;
    const [start, end] = selection();
    const edit =
      event.key === "Enter" && plain && !event.shiftKey ? continueList(value, start, end) : event.key === "Tab" && plain ? indentListItems(value, start, end, event.shiftKey) : null;
    if (edit) {
      event.preventDefault();
      apply(edit);
    }
  };

  const changeMode = (next: Mode) => {
    setMode(next);
    if (next !== "write" && !blank) preview.load(value);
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
    if (empty || tooLong || pending || images.uploading > 0 || videoHolds) return;
    onSubmit();
  };

  const words = variant === "post" && !empty ? wordCount(value) : 0;
  const minutes = Math.max(1, Math.round(expectedReadingMs(words, bodyImages(value).length) / 60_000));

  const editor = (
    <div
      className={dragging ? "relative rounded-lg outline-2 outline-offset-2 outline-ring" : "relative"}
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
        onChange={(event) => {
          onChange(event.target.value);
          suggestions.track();
        }}
        onSelect={suggestions.track}
        onClick={suggestions.track}
        {...suggestions.fieldProps}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label={label}
        aria-invalid={tooLong || Boolean(error) || undefined}
        readOnly={pending}
        autoFocus={autoFocus}
        onBlur={() => {
          images.rememberCaret();
          suggestions.close();
        }}
        onScroll={(event) => {
          // Side by side, the preview scrolls along (by share of the way down).
          const pane = previewPane.current;
          if (mode !== "split" || !pane) return;
          const source = event.currentTarget;
          const share = source.scrollTop / Math.max(1, source.scrollHeight - source.clientHeight);
          pane.scrollTop = share * (pane.scrollHeight - pane.clientHeight);
        }}
        onPaste={(event) => {
          if (pending) return;
          const files = filesOf(event.clipboardData);
          if (files.length > 0) {
            event.preventDefault();
            images.uploadFiles(files);
            return;
          }
          const [start, end] = selection();
          const link = pasteAsLink(value, start, end, event.clipboardData.getData("text/plain"));
          if (link) {
            event.preventDefault();
            apply(link);
          }
        }}
        rows={3}
        size={mode === "split" ? "pane" : variant === "post" ? "lg" : "md"}
      />
      {suggestions.list}
    </div>
  );

  const previewBox = (
    <div
      ref={previewPane}
      className={`rounded-lg border border-border px-3.5 py-3 ${variant === "post" ? "min-h-80" : "min-h-20"} ${mode === "split" ? "max-h-[70vh] overflow-y-auto" : ""}`}
      aria-live={mode === "split" ? "off" : "polite"}
      aria-busy={preview.loading || undefined}
      aria-label={mode === "split" ? t("preview") : undefined}
      role={mode === "split" ? "region" : undefined}
    >
      <PreviewContent value={value} variant={variant} state={preview} keepStale={mode === "split"} />
    </div>
  );

  return (
    <div className="flex flex-col gap-2" data-slot="markdown-composer" data-layout={mode === "split" ? "split" : undefined}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={mode} onValueChange={(next) => changeMode(next as Mode)}>
          <TabsList aria-label={t("mode")}>
            <TabsTrigger value="write" size="sm">
              {t("write")}
            </TabsTrigger>
            <TabsTrigger value="preview" size="sm">
              {t("preview")}
            </TabsTrigger>
            {canSplit ? (
              <TabsTrigger value="split" size="sm">
                {t("sideBySide")}
              </TabsTrigger>
            ) : null}
          </TabsList>
        </Tabs>
        {words > 0 ? <p className="text-xs text-muted-foreground tabular-nums">{t("stats", { words, minutes })}</p> : null}
      </div>
      {mode !== "preview" ? (
        <ComposerToolbar set={set} disabled={pending} mac={mac} onAction={run} toolState={{ video: !videoOffered ? "hidden" : videoInUse ? "disabled" : undefined }} />
      ) : null}
      <FilePicker ref={picker} accept={IMAGE_FILE_ACCEPT} multiple onFiles={images.uploadFiles} />
      {videoOffered ? <FilePicker ref={videoPicker} accept={VIDEO_FILE_ACCEPT} onFiles={([file]) => file && video?.pick(file)} /> : null}
      {mode === "split" ? (
        <div className="grid grid-cols-2 items-start gap-3">
          {editor}
          {previewBox}
        </div>
      ) : mode === "write" ? (
        editor
      ) : (
        previewBox
      )}
      {video ? <VideoUploadRow view={video} onCancel={video.cancel} onRetry={video.retry} onRemove={video.remove} onChangeThumbnail={video.changeThumbnail} /> : null}
      {beforeActions}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`text-xs ${tooLong || note ? "text-destructive" : "text-muted-foreground"}`} role={note || tooLong ? "alert" : undefined}>
          {note ?? sizeNote()}
        </p>
        <div className="ml-auto flex max-w-full min-w-0 items-center gap-2">
          {besideSubmit}
          {onCancel ? (
            <Button variant="ghost" size={variant === "post" ? "md" : "sm"} onClick={onCancel} disabled={pending}>
              {t("cancel")}
            </Button>
          ) : null}
          <Button variant="primary" size={variant === "post" ? "md" : "sm"} onClick={submit} loading={pending} disabled={empty || tooLong || images.uploading > 0 || videoHolds}>
            {submitLabel}
          </Button>
        </div>
      </div>
      {dialog?.kind === "link" ? (
        <LinkDialog
          key={dialog.opened}
          open
          onOpenChange={(open) => (open ? undefined : setDialog(null))}
          returnFocus={field}
          initial={linkDialogStart(value, dialog.range[0], dialog.range[1])}
          onInsert={(link) => applyAt(dialog.range, (text, start, end) => insertLink(text, start, end, link))}
        />
      ) : null}
      {dialog?.kind === "image" ? (
        <ImageDialog
          key={dialog.opened}
          open
          onOpenChange={(open) => (open ? undefined : setDialog(null))}
          returnFocus={field}
          onUpload={() => images.whenLoggedIn(() => picker.current?.click())}
          onInsert={(image) => applyAt(dialog.range, (text, start, end) => insertImage(text, start, end, image))}
        />
      ) : null}
    </div>
  );
}

interface PreviewState {
  preview: { body: string; html: string | null } | null;
  loading: boolean;
  load: (body: string) => void;
}

/**
 * The preview of the text, rendered on the server by THE content renderer (`previewBody`). `live`
 * (side by side): it follows the text a moment after typing stops.
 */
function useBodyPreview(value: string, variant: "comment" | "post", live: boolean): PreviewState {
  const [preview, setPreview] = useState<PreviewState["preview"]>(null);
  const [loading, startPreview] = useTransition();
  const load = (body: string) => {
    if (body.trim() === "" || preview?.body === body) return;
    startPreview(async () => {
      // A failed call (network, server) is the preview's error state, never a broken composer.
      const result = await previewBody(body, variant).catch(() => null);
      setPreview({ body, html: result?.success && result.data ? result.data.html : null });
    });
  };
  const latestLoad = useRef(load);
  useEffect(() => {
    latestLoad.current = load;
  });
  useEffect(() => {
    if (!live) return;
    const timer = setTimeout(() => latestLoad.current(value), LIVE_PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [live, value]);
  return { preview, loading, load };
}

/** The preview's content: empty, loading, the rendered body or an error. `keepStale`: show the last render while the next one loads. */
function PreviewContent({ value, variant, state, keepStale }: { value: string; variant: "comment" | "post"; state: PreviewState; keepStale: boolean }) {
  const t = useTranslations("Composer");
  const { preview, loading } = state;
  if (value.trim() === "") return <p className="text-sm text-muted-foreground">{t("previewEmpty")}</p>;
  const current = preview !== null && (preview.body === value || keepStale);
  if (!current || (loading && !keepStale)) return <p className="text-sm text-muted-foreground">{t("previewLoading")}</p>;
  if (preview.html === null) return <p className="text-sm text-destructive">{t("previewError")}</p>;
  return <RenderedBody html={preview.html} variant={variant} />;
}
