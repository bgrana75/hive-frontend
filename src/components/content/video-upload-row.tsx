"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { useRef } from "react";

import { Button } from "@/components/ui/button";
import { FilePicker } from "@/components/ui/file-picker";
import { InsertVideoIcon } from "@/components/ui/icons";
import { Progress } from "@/components/ui/progress";
import { VIDEO_UPLOAD_LIMITS } from "@/config/threespeak";
import { IMAGE_FILE_ACCEPT } from "@/domain/media/image-upload";
import { proxiedImageUrl } from "@/domain/media/media";
import type { VideoUploadError } from "@/domain/media/video-upload";

import type { VideoUploadView } from "./use-video-upload";

export type VideoUploadRowProps = {
  view: VideoUploadView;
  onCancel: () => void;
  onRetry: () => void;
  onRemove: () => void;
  onChangeThumbnail: (file: File) => void;
};

/** Errors a new attempt can fix (a new token, the network back); the others need another file. */
const RETRYABLE: ReadonlySet<VideoUploadError> = new Set(["expired", "unavailable", "failed", "rate-limited"]);

/**
 * The composer's video row (one upload at a time): the thumbnail, the file, where the upload is
 * (checking, uploading with the share 3Speak confirmed, reconnecting, uploaded, failed and why) and
 * what can be done (cancel, try again, remove, change the thumbnail). The text above stays editable.
 * Presentational: `useVideoUpload` owns the upload; /dev/ui shows every state.
 */
export function VideoUploadRow({ view, onCancel, onRetry, onRemove, onChangeThumbnail }: VideoUploadRowProps) {
  const t = useTranslations("Composer.video");
  const picker = useRef<HTMLInputElement>(null);
  const { state, thumbnail, fileName, mode } = view;
  if (state.phase === "idle") return null;

  const percent = state.phase === "uploading" && state.total > 0 ? Math.floor((state.acknowledged / state.total) * 100) : 0;
  const limits = VIDEO_UPLOAD_LIMITS[mode];
  const status =
    state.phase === "checking"
      ? t("checking")
      : state.phase === "uploading"
        ? state.reconnecting
          ? t("reconnecting", { percent })
          : t("uploading", { percent })
        : state.phase === "uploaded"
          ? t("uploaded")
          : t(`errors.${state.error}`, { maxMb: Math.round(limits.maxBytes / (1024 * 1024)), seconds: limits.maxSeconds ?? 0 });
  const thumbnailNote = thumbnail.status === "uploading" ? t("thumbnailUploading") : thumbnail.status === "failed" ? t("thumbnailFailed") : null;
  const src = thumbnail.status === "ready" ? proxiedImageUrl(thumbnail.url) : null;
  const working = state.phase === "checking" || state.phase === "uploading";

  return (
    <div className="flex gap-3 rounded-lg border border-border p-3" data-slot="video-upload-row" data-phase={state.phase}>
      <div className={`relative shrink-0 overflow-hidden rounded-md bg-muted ${mode === "short" ? "h-20 w-12" : "h-14 w-24"}`}>
        {src ? (
          <Image src={src} alt={t("thumbnailAlt")} fill sizes="96px" className="object-cover" />
        ) : (
          <span className="flex size-full items-center justify-center text-muted-foreground [&_svg]:size-5">
            <InsertVideoIcon aria-hidden />
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="flex min-w-0 items-baseline gap-2 text-sm">
          <span className="shrink-0 font-semibold">{mode === "short" ? t("kindShort") : t("kindLong")}</span>
          {fileName ? <span className="truncate text-muted-foreground">{fileName}</span> : null}
        </p>
        {working ? (
          <Progress value={state.phase === "uploading" ? percent / 100 : null} label={t("progressLabel")} tone={state.phase === "uploading" && state.reconnecting ? "muted" : "active"} />
        ) : null}
        <p className={`text-xs ${state.phase === "failed" ? "text-destructive" : "text-muted-foreground"}`} role={state.phase === "failed" ? "alert" : "status"}>
          {status}
        </p>
        {thumbnailNote ? <p className="text-xs text-muted-foreground">{thumbnailNote}</p> : null}
        <div className="flex flex-wrap gap-2 pt-0.5">
          {working ? (
            <Button variant="ghost" size="sm" onClick={onCancel}>
              {t("cancel")}
            </Button>
          ) : null}
          {state.phase === "failed" && RETRYABLE.has(state.error) ? (
            <Button variant="secondary" size="sm" onClick={onRetry}>
              {t("retry")}
            </Button>
          ) : null}
          {state.phase === "uploading" || state.phase === "uploaded" ? (
            <Button variant="ghost" size="sm" onClick={() => picker.current?.click()} disabled={thumbnail.status === "uploading"}>
              {t("changeThumbnail")}
            </Button>
          ) : null}
          {state.phase === "uploaded" || state.phase === "failed" ? (
            <Button variant="ghost" size="sm" onClick={onRemove}>
              {t("remove")}
            </Button>
          ) : null}
        </div>
        <FilePicker ref={picker} accept={IMAGE_FILE_ACCEPT} onFiles={([file]) => file && onChangeThumbnail(file)} />
      </div>
    </div>
  );
}
