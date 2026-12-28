"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { TextField } from "@/components/form/text-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ErrorState } from "@/components/ui/error-state";
import { ChevronDownIcon, PlusIcon, PostsIcon } from "@/components/ui/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { DRAFT_LIMITS, draftContentOf, MAX_TEMPLATE_NAME_LENGTH, type DraftContent, type DraftSummary } from "@/domain/draft/draft";

import type { DraftServer } from "@/components/post/use-post-draft";

/**
 * Templates in the composer: the header's Templates menu with "Start from a template" (a picker:
 * into an empty form at once; over written text it asks, and starts a NEW post from the template,
 * so what was written stays in the drafts) and "Save as template" (a name, then the form's title,
 * body, tags, community and blog choice are kept as a template). Templates are drafts of kind
 * "template" (src/domain/draft).
 */
export function ComposerTemplatesMenu({
  content,
  blank,
  disabled,
  server,
  onStart,
}: {
  /** The form's fields now (what Save as template keeps). */
  content: DraftContent;
  /** Nothing written yet: a template goes straight in. */
  blank: boolean;
  disabled?: boolean;
  server: DraftServer;
  /** Puts a template's fields in the composer: `asNewPost` starts a new post (the current one stays a draft). */
  onStart: (content: DraftContent, asNewPost: boolean) => void;
}) {
  const t = useTranslations("Templates");
  const [dialog, setDialog] = useState<"pick" | "save" | null>(null);
  const close = (open: boolean) => (open ? null : setDialog(null));
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger disabled={disabled} render={<Button variant="ghost" size="sm" />}>
          {t("menu")}
          <ChevronDownIcon aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => setDialog("pick")}>
            <PostsIcon aria-hidden />
            {t("start")}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={blank} onClick={() => setDialog("save")}>
            <PlusIcon aria-hidden />
            {t("save")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <TemplatePickerDialog open={dialog === "pick"} onOpenChange={close} blank={blank} server={server} onStart={onStart} />
      <SaveTemplateDialog open={dialog === "save"} onOpenChange={close} content={content} server={server} />
    </>
  );
}

type ListState = { status: "loading" } | { status: "error" } | { status: "ready"; templates: DraftSummary[] };

/** The viewer's templates to start from: loading, error with retry, empty, then one button per template. */
export function TemplatePickerDialog({
  open,
  onOpenChange,
  blank,
  server,
  onStart,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  blank: boolean;
  server: DraftServer;
  onStart: (content: DraftContent, asNewPost: boolean) => void;
}) {
  const t = useTranslations("Templates");
  const words = useTranslations("Drafts");
  const [list, setList] = useState<ListState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [confirming, setConfirming] = useState<DraftSummary | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void server
      .list("template")
      .catch(() => null)
      .then((result) => {
        if (live) setList(result?.success ? { status: "ready", templates: result.data } : { status: "error" });
      });
    return () => {
      live = false;
    };
  }, [open, attempt, server]);

  const reset = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setConfirming(null);
      setList({ status: "loading" });
    }
  };

  const start = async (template: DraftSummary, asNewPost: boolean) => {
    setOpening(template.id);
    const result = await server.load(template.id).catch(() => null);
    setOpening(null);
    if (!result?.success || result.data === null) {
      toast.error(t("openFailed"));
      return;
    }
    onStart({ ...draftContentOf(result.data), cover: null }, asNewPost);
    reset(false);
  };

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent>
        {confirming ? (
          <>
            <DialogHeader>
              <DialogTitle>{t("replaceTitle")}</DialogTitle>
              <DialogDescription>{t("replaceBody", { name: confirming.label })}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setConfirming(null)}>
                {t("back")}
              </Button>
              <Button variant="primary" loading={opening === confirming.id} onClick={() => void start(confirming, true)}>
                {t("startNew")}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t("pickTitle")}</DialogTitle>
              <DialogDescription>{t("pickDescription")}</DialogDescription>
            </DialogHeader>
            {list.status === "loading" ? (
              <div className="flex flex-col gap-2" aria-busy>
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : list.status === "error" ? (
              <ErrorState
                title={t("loadFailed")}
                action={
                  <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
                    {t("retry")}
                  </Button>
                }
              />
            ) : list.templates.length === 0 ? (
              <p className="rounded-lg bg-muted px-3 py-3 text-sm text-muted-foreground">{t("none")}</p>
            ) : (
              <ul className="-mx-2 flex max-h-80 flex-col overflow-y-auto" data-slot="template-picker">
                {list.templates.map((template) => (
                  <li key={template.id}>
                    <Button
                      variant="ghost"
                      className="h-auto w-full flex-col items-start gap-0.5 rounded-lg px-2 py-2 text-left"
                      loading={opening === template.id}
                      onClick={() => (blank ? void start(template, false) : setConfirming(template))}
                    >
                      <span className="w-full truncate">{template.label}</span>
                      <span className="w-full truncate text-[13px] font-normal text-muted-foreground">
                        {template.community ? template.community.title : words("noCommunity")} · {words("words", { count: template.words })}
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <DialogFooter>
              <DialogClose render={<Button variant="ghost" />}>{t("cancel")}</DialogClose>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Asks for a name and keeps the form's fields as a new template. */
export function SaveTemplateDialog({
  open,
  onOpenChange,
  content,
  server,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  content: DraftContent;
  server: DraftServer;
}) {
  const t = useTranslations("Templates");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setName("");
      setError(null);
    }
  };

  const save = async () => {
    if (name.trim() === "") {
      setError(t("nameRequired"));
      return;
    }
    setSaving(true);
    const result = await server
      .save({ ...draftContentOf(content), cover: null, id: crypto.randomUUID(), kind: "template", name: name.trim() })
      .catch(() => null);
    setSaving(false);
    if (!result?.success) {
      setError(result?.error === "full" ? t("full", { max: DRAFT_LIMITS.template }) : t("saveFailed"));
      return;
    }
    toast.success(t("saved", { name: name.trim() }));
    change(false);
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("saveTitle")}</DialogTitle>
          <DialogDescription>{t("saveDescription")}</DialogDescription>
        </DialogHeader>
        <TextField
          label={t("name")}
          placeholder={t("namePlaceholder")}
          value={name}
          maxLength={MAX_TEMPLATE_NAME_LENGTH}
          onValueChange={(next) => {
            setName(next);
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") void save();
          }}
          error={error ?? undefined}
          required
        />
        <DialogFooter>
          <DialogClose render={<Button variant="ghost" />}>{t("cancel")}</DialogClose>
          <Button variant="primary" loading={saving} onClick={() => void save()}>
            {t("saveConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Renames a template (the Drafts page's Templates list). */
export function RenameTemplateDialog({
  template,
  onOpenChange,
  rename,
  onRenamed,
}: {
  template: DraftSummary | null;
  onOpenChange: (open: boolean) => void;
  rename: (id: string, name: string) => Promise<{ success: boolean; error?: string }>;
  onRenamed: (id: string, name: string) => void;
}) {
  const t = useTranslations("Templates");
  const [name, setName] = useState(template?.label ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shownFor, setShownFor] = useState(template?.id ?? null);
  // A new template to rename starts from its own name.
  if ((template?.id ?? null) !== shownFor) {
    setShownFor(template?.id ?? null);
    setName(template?.label ?? "");
    setError(null);
  }

  const save = async () => {
    if (!template) return;
    if (name.trim() === "") {
      setError(t("nameRequired"));
      return;
    }
    setSaving(true);
    const result = await rename(template.id, name.trim()).catch(() => null);
    setSaving(false);
    if (!result?.success) {
      setError(t("renameFailed"));
      return;
    }
    onRenamed(template.id, name.trim());
    onOpenChange(false);
  };

  return (
    <Dialog open={template !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("renameTitle")}</DialogTitle>
        </DialogHeader>
        <TextField
          label={t("name")}
          value={name}
          maxLength={MAX_TEMPLATE_NAME_LENGTH}
          onValueChange={(next) => {
            setName(next);
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") void save();
          }}
          error={error ?? undefined}
          required
        />
        <DialogFooter>
          <DialogClose render={<Button variant="ghost" />}>{t("cancel")}</DialogClose>
          <Button variant="primary" loading={saving} onClick={() => void save()}>
            {t("renameConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
