"use client";

import Image from "next/image";
import { useId } from "react";
import { useTranslations } from "next-intl";

import { FieldHint } from "@/components/form/field-parts";
import { RadioTile, RadioTileGroup } from "@/components/ui/radio-group";
import { coverCandidates, leadVideoOf } from "@/domain/content/content";
import { proxiedImageUrl } from "@/domain/media/media";

export type CoverChooserProps = {
  /** The post's body: the pictures to choose from are its own, after its video's thumbnail (`coverCandidates`). */
  body: string;
  /** The thumbnail of the 3Speak video the post carries: the first candidate, and the default cover. */
  thumbnail?: string | null;
  /** The chosen picture; null (or one no longer in the body) means the first. */
  cover: string | null;
  onChange: (cover: string) => void;
  disabled?: boolean;
};

/**
 * "Cover image": which of the post's pictures its card shows (first in metadata `image`, the picture
 * Hive front-ends and our feed take). A row of thumbnails, one chosen (a radio group: arrow keys
 * move). Hidden when the post has fewer than two pictures. When the post leads with a video, the
 * card plays the video and shows the cover before it starts; the hint says so.
 */
export function CoverChooser({ body, thumbnail = null, cover, onChange, disabled = false }: CoverChooserProps) {
  const t = useTranslations("PostComposer.cover");
  const labelId = useId();
  const hintId = useId();
  const images = coverCandidates(body, thumbnail);
  if (images.length < 2) return null;
  const chosen = cover !== null && images.includes(cover) ? cover : images[0];
  return (
    <div className="flex flex-col gap-2" data-slot="cover-chooser">
      <span id={labelId} className="text-sm leading-snug font-semibold">
        {t("label")}
      </span>
      <RadioTileGroup value={chosen} onValueChange={(value) => onChange(String(value))} aria-labelledby={labelId} aria-describedby={hintId} disabled={disabled}>
        {images.map((image, index) => {
          const src = proxiedImageUrl(image);
          return (
            <RadioTile key={image} value={image} aria-label={t("image", { number: index + 1, count: images.length })}>
              {src ? <Image src={src} alt="" fill sizes="80px" className="object-cover" /> : null}
            </RadioTile>
          );
        })}
      </RadioTileGroup>
      <FieldHint id={hintId}>{thumbnail || leadVideoOf(body) ? t("hintVideo") : t("hint")}</FieldHint>
    </div>
  );
}
