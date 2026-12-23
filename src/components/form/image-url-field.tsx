"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { useRequireLogin } from "@/components/auth/use-require-login";
import { uploadImageFile } from "@/components/content/image-upload-client";
import { Button } from "@/components/ui/button";
import { FilePicker } from "@/components/ui/file-picker";
import { ImageIcon } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { IMAGE_FILE_ACCEPT, MAX_UPLOAD_BYTES, type ImageUploadResult } from "@/domain/media/image-upload";

import { StackedField, type FieldTextProps } from "./field-parts";

export type ImageUrlFieldProps = FieldTextProps & {
  value: string;
  onValueChange: (value: string) => void;
  /** Disables typing and uploading (while the form is being sent). */
  disabled?: boolean;
  maxLength?: number;
  placeholder?: string;
  /** The upload; defaults to the app's image upload route (the composer's). Replaced in tests and /dev/ui. */
  upload?: (file: File) => Promise<ImageUploadResult>;
};

/**
 * A labelled image address with "Upload": paste a link, or pick a file that goes through the
 * app's one image upload (the composer's route, checks and errors) and fills in its URL. Logged
 * out, Upload opens the login dialog first. An upload error shows as the field's error until the
 * next try.
 */
export function ImageUrlField({ label, hint, error, value, onValueChange, disabled = false, maxLength, placeholder, upload = uploadImageFile }: ImageUrlFieldProps) {
  const t = useTranslations("Composer.upload");
  const ui = useTranslations("UI.imageField");
  const requireLogin = useRequireLogin();
  const picker = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const send = async ([file]: File[]) => {
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    const result = await upload(file);
    setUploading(false);
    if (result.ok) onValueChange(result.url);
    else setUploadError(t(`errors.${result.error}`, { max: Math.floor(MAX_UPLOAD_BYTES / 1_000_000) }));
  };

  return (
    <StackedField label={label} hint={hint} error={uploadError ?? error}>
      {(ids) => (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <Input
              id={ids.controlId}
              type="url"
              inputMode="url"
              value={value}
              placeholder={placeholder}
              maxLength={maxLength}
              readOnly={disabled || uploading}
              aria-describedby={ids.describedBy}
              aria-invalid={ids.invalid || undefined}
              onValueChange={(next) => {
                setUploadError(null);
                onValueChange(next);
              }}
            />
          </div>
          <FilePicker ref={picker} accept={IMAGE_FILE_ACCEPT} onFiles={(files) => void send(files)} />
          <Button
            variant="secondary"
            loading={uploading}
            disabled={disabled}
            onClick={requireLogin("uploadImage", () => picker.current?.click())}
          >
            <ImageIcon aria-hidden />
            {uploading ? ui("uploading") : ui("upload")}
          </Button>
        </div>
      )}
    </StackedField>
  );
}
