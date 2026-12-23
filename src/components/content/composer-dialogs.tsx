"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent, type RefObject } from "react";

import { RadioGroupField } from "@/components/form/radio-group-field";
import { TextField } from "@/components/form/text-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UploadIcon } from "@/components/ui/icons";
import { isWebUrl, type ImageAlignment } from "@/lib/markdown-format";

/** An address as typed: "example.com" gets https:// in front; anything with a scheme is kept as is. */
const withScheme = (text: string) => {
  const trimmed = text.trim();
  return trimmed === "" || /^[a-z][\w+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
};

interface DialogBase {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where focus goes when the dialog closes (the text field). */
  returnFocus: RefObject<HTMLTextAreaElement | null>;
}

/** The link dialog: the text and the address; the address must be a web address. Mount it with a `key` per opening. */
export function LinkDialog({
  open,
  onOpenChange,
  returnFocus,
  initial,
  onInsert,
}: DialogBase & { initial: { label: string; url: string }; onInsert: (link: { label: string; url: string }) => void }) {
  const t = useTranslations("Composer.linkDialog");
  const [label, setLabel] = useState(initial.label);
  const [url, setUrl] = useState(initial.url);
  const [tried, setTried] = useState(false);
  const address = withScheme(url);
  const valid = isWebUrl(address);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!valid) return;
    onOpenChange(false);
    onInsert({ label, url: address });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent finalFocus={returnFocus}>
        <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
          </DialogHeader>
          <TextField label={t("text")} hint={t("textHint")} value={label} onValueChange={setLabel} autoFocus={initial.label === ""} />
          <TextField
            label={t("url")}
            placeholder={t("urlPlaceholder")}
            value={url}
            onValueChange={setUrl}
            inputMode="url"
            autoFocus={initial.label !== ""}
            required
            error={tried && !valid ? t("invalidUrl") : undefined}
          />
          <DialogFooter>
            <DialogClose render={<Button variant="ghost" />}>{t("cancel")}</DialogClose>
            <Button variant="primary" type="submit">
              {t("insert")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const ALIGNMENTS: readonly ImageAlignment[] = ["none", "center", "left", "right"];
const ALIGN_LABELS = { none: "alignNone", center: "alignCenter", left: "alignLeft", right: "alignRight" } as const;

/**
 * The image dialog: upload from the device (the composer's one upload path), or an image's web
 * address with a description (alt text) and a position (in the text, centred, left or right with
 * the text beside it). Mount it with a `key` per opening.
 */
export function ImageDialog({
  open,
  onOpenChange,
  returnFocus,
  onUpload,
  onInsert,
}: DialogBase & { onUpload: () => void; onInsert: (image: { url: string; alt: string; align: ImageAlignment }) => void }) {
  const t = useTranslations("Composer.imageDialog");
  const [url, setUrl] = useState("");
  const [alt, setAlt] = useState("");
  const [align, setAlign] = useState<ImageAlignment>("none");
  const [tried, setTried] = useState(false);
  const address = withScheme(url);
  const valid = isWebUrl(address);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!valid) return;
    onOpenChange(false);
    onInsert({ url: address, alt, align });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent placement="adaptive" finalFocus={returnFocus}>
        <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
          </DialogHeader>
          <Button
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
              onUpload();
            }}
          >
            <UploadIcon />
            {t("upload")}
          </Button>
          <p className="text-center text-[13px] text-muted-foreground">{t("or")}</p>
          <TextField
            label={t("url")}
            placeholder={t("urlPlaceholder")}
            value={url}
            onValueChange={setUrl}
            inputMode="url"
            required
            error={tried && !valid ? t("invalidUrl") : undefined}
          />
          <TextField label={t("alt")} hint={t("altHint")} value={alt} onValueChange={setAlt} />
          <RadioGroupField
            label={t("align")}
            value={align}
            onValueChange={(value) => setAlign(value as ImageAlignment)}
            options={ALIGNMENTS.map((value) => ({ value, label: t(ALIGN_LABELS[value]) }))}
          />
          <DialogFooter>
            <DialogClose render={<Button variant="ghost" />}>{t("cancel")}</DialogClose>
            <Button variant="primary" type="submit">
              {t("insert")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
