"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type RefObject } from "react";

import { useRequireLogin } from "@/components/auth/use-require-login";
import {
  imageMarkdown,
  insertPlaceholder,
  removePlaceholder,
  replacePlaceholder,
  uploadPlaceholder,
  type ImageUploadError,
  type ImageUploadResult,
} from "@/domain/media/image-upload";

import { uploadImageFile } from "./image-upload-client";

export interface ImageUploadState {
  /** Uploads the files one after another (logged out: the login dialog first). */
  uploadFiles: (files: File[]) => void;
  /** Images still uploading: the text holds a placeholder for each, so posting waits. */
  uploading: number;
  /** Why the last upload failed, until the next one starts. */
  error: ImageUploadError | null;
  /** Runs `run` when logged in; logged out, opens the login dialog (the toolbar's file picker). */
  whenLoggedIn: (run: () => void) => void;
  /** The field's onBlur: remembers the caret, so an image picked from the toolbar lands where the writer was. */
  rememberCaret: () => void;
}

/**
 * Image uploads into a controlled text field: each file gets a placeholder at the caret at once
 * ("![Uploading image 1…]()"), replaced by `![](url)` when the upload succeeds and removed when it
 * fails. Files go one at a time, in order. The text may change while an image uploads; only its
 * placeholder is touched.
 */
export function useImageUpload({
  value,
  onChange,
  field,
  upload = uploadImageFile,
}: {
  value: string;
  onChange: (value: string) => void;
  field: RefObject<HTMLTextAreaElement | null>;
  upload?: (file: File) => Promise<ImageUploadResult>;
}): ImageUploadState {
  const t = useTranslations("Composer.upload");
  const requireLogin = useRequireLogin();
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<ImageUploadError | null>(null);
  // The newest text and change handler, for uploads that finish after later renders.
  const latest = useRef({ value, onChange });
  const counter = useRef(0);
  const caret = useRef<number | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    latest.current = { value, onChange };
  }, [value, onChange]);

  const write = (text: string) => {
    latest.current.value = text;
    latest.current.onChange(text);
  };

  const start = (files: File[]) => {
    setError(null);
    let text = latest.current.value;
    // At the caret while the field has focus (a paste, a drop) or where it was last; else at the end.
    const focused = field.current !== null && field.current === document.activeElement;
    let at = (focused ? field.current?.selectionStart : caret.current) ?? text.length;
    const items = files.map((file) => {
      counter.current += 1;
      const placeholder = uploadPlaceholder(t("placeholder", { number: counter.current }));
      ({ text, caret: at } = insertPlaceholder(text, at, placeholder));
      return { file, placeholder };
    });
    caret.current = at;
    write(text);
    setUploading((count) => count + items.length);
    for (const { file, placeholder } of items) {
      queue.current = queue.current.then(async () => {
        const result = await upload(file);
        const now = latest.current.value;
        if (result.ok) write(replacePlaceholder(now, placeholder, imageMarkdown(result.url)));
        else {
          write(removePlaceholder(now, placeholder));
          setError(result.error);
        }
        setUploading((count) => count - 1);
      });
    }
  };

  const uploadFiles = (files: File[]) => {
    if (files.length === 0) return;
    requireLogin("uploadImage", () => start(files))();
  };

  const whenLoggedIn = (run: () => void) => requireLogin("uploadImage", () => run())();

  const rememberCaret = () => {
    caret.current = field.current?.selectionStart ?? null;
  };

  return { uploadFiles, uploading, error, whenLoggedIn, rememberCaret };
}

/** The files a paste or a drop carries (empty for plain text). */
export function filesOf(data: DataTransfer | null): File[] {
  return data ? Array.from(data.files) : [];
}
