"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { useRequireLogin } from "@/components/auth/use-require-login";
import { usePostingErrorMessage } from "@/components/content/use-posting-error";
import { ImageUrlField } from "@/components/form/image-url-field";
import { TextareaField } from "@/components/form/textarea-field";
import { TextField } from "@/components/form/text-field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { routes } from "@/config/routes";
import type { ImageUploadResult } from "@/domain/media/image-upload";
import type { Session } from "@/domain/session/session";
import { submitPostingAction } from "@/domain/signing/posting.chain";
import {
  mergeProfileMetadata,
  normaliseProfileFields,
  profileFieldMaxLength,
  profileFieldProblems,
  profileMetadataDigest,
  type EditableProfile,
  type ProfileFieldProblem,
  type ProfileFields,
} from "@/domain/user/profile-edit";
import { checkProfileUpdated, readEditableProfile } from "@/domain/user/profile-edit.actions";

/** How long the form waits for Hive's database to show the update before opening the profile anyway. */
const SYNC_ATTEMPTS = 8;
const SYNC_INTERVAL_MS = 2_500;

/** What the form calls; the real ones by default, replaced in tests and /dev/ui. */
export interface ProfileEditDeps {
  read: typeof readEditableProfile;
  send: typeof submitPostingAction;
  check: typeof checkProfileUpdated;
  upload?: (file: File) => Promise<ImageUploadResult>;
  wait: (ms: number) => Promise<void>;
  /** After saving; opens the profile by default. */
  done?: (account: string) => void;
}

const DEFAULT_DEPS: ProfileEditDeps = {
  read: readEditableProfile,
  send: submitPostingAction,
  check: checkProfileUpdated,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Editing one's own profile (`/settings/profile`): display name, about, location, website, profile
 * and cover image (paste a link or upload through the app's one image upload). Saving reads the
 * account's current metadata from the chain again, merges the edited fields into it
 * (profile-edit.ts: every other key is kept) and sends the `updateProfile` posting action through
 * the one switch: the server signs it for a server-signing session, the wallet otherwise. Metadata
 * that is not valid JSON is never replaced without the user's confirmation. After sending, it waits
 * a few seconds for Hive's database to have the update, then opens the profile.
 */
export function ProfileEditForm({ initial, deps: overrides }: { initial: EditableProfile; deps?: Partial<ProfileEditDeps> }) {
  const deps = { ...DEFAULT_DEPS, ...overrides };
  const t = useTranslations("ProfileEdit");
  const router = useRouter();
  const requireLogin = useRequireLogin();
  const messageOf = usePostingErrorMessage();
  const form = useRef<HTMLDivElement>(null);
  const [fields, setFields] = useState<ProfileFields>(initial.fields);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);

  const problems = profileFieldProblems(fields);
  const hasProblems = Object.keys(problems).length > 0;
  const unchanged = sameFields(normaliseProfileFields(fields), normaliseProfileFields(initial.fields));
  const shown = tried ? problems : {};

  const change = (next: Partial<ProfileFields>) => {
    setFields((current) => ({ ...current, ...next }));
    setError(null);
  };

  const problemText = (field: keyof ProfileFields, problem: ProfileFieldProblem | undefined) =>
    problem === "too-long" ? t("errors.tooLong", { max: profileFieldMaxLength(field) }) : problem === "invalid" ? t(`errors.invalid.${field}`) : undefined;

  const save = async (session: Session, reset: boolean) => {
    setPending(true);
    setError(null);
    setStatus(null);
    // The metadata as the chain has it now: other apps may have written to it since the page loaded.
    const fresh = await deps.read();
    if (!fresh.success || !fresh.data) {
      setPending(false);
      setError(fresh.error === "rate-limited" ? t("errors.rateLimited") : t("errors.readFailed"));
      return;
    }
    if (!fresh.data.baseValid && !reset) {
      setPending(false);
      setConfirmingReset(true);
      return;
    }
    const input = { fields: normaliseProfileFields(fields), base: fresh.data.base, reset };
    const written = mergeProfileMetadata(input.base, input.fields, reset);
    if (written === null) {
      setPending(false);
      setError(t("errors.tooLarge"));
      return;
    }
    const result = await deps.send(session, "updateProfile", input);
    if (!result.ok) {
      setPending(false);
      setError(result.error === "rate-limited" ? t("errors.rateLimited") : messageOf(result.error, "profile"));
      return;
    }
    setStatus(t("saved"));
    const digest = await profileMetadataDigest(written);
    for (let attempt = 0; attempt < SYNC_ATTEMPTS; attempt++) {
      await deps.wait(SYNC_INTERVAL_MS);
      const checked = await deps.check(digest);
      if (!checked.success || checked.data?.updated) break;
    }
    if (deps.done) {
      setPending(false);
      deps.done(session.account);
      return;
    }
    router.push(routes.user(session.account));
    router.refresh();
  };

  const submit = () => {
    setTried(true);
    if (hasProblems) {
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    if (!pending) requireLogin("editProfile", (session) => void save(session, false))();
  };

  const confirmReset = () => {
    setConfirmingReset(false);
    requireLogin("editProfile", (session) => void save(session, true))();
  };

  return (
    <Card ref={form} as="section" padding="lg" flushOnPhone aria-labelledby="profile-edit-title" data-slot="profile-edit">
      <h1 id="profile-edit-title" className="font-display text-xl font-semibold">
        {t("title")}
      </h1>
      <p className="text-[13px] text-muted-foreground">{t("onChain")}</p>
      {initial.baseValid ? null : (
        <p className="rounded-lg bg-muted px-3 py-2 text-[13px] text-muted-foreground" role="note">
          {t("invalidMetadata")}
        </p>
      )}
      <div className="flex flex-col gap-4 pt-1">
        <TextField
          label={t("fields.name")}
          value={fields.name}
          maxLength={profileFieldMaxLength("name") * 2}
          readOnly={pending}
          autoComplete="nickname"
          onValueChange={(name) => change({ name })}
          error={problemText("name", shown.name)}
        />
        <TextareaField
          label={t("fields.about")}
          hint={t("hints.about", { max: profileFieldMaxLength("about") })}
          value={fields.about}
          rows={3}
          readOnly={pending}
          onChange={(event) => change({ about: event.target.value })}
          error={problemText("about", shown.about)}
        />
        <TextField
          label={t("fields.location")}
          value={fields.location}
          maxLength={profileFieldMaxLength("location") * 2}
          readOnly={pending}
          onValueChange={(location) => change({ location })}
          error={problemText("location", shown.location)}
        />
        <TextField
          label={t("fields.website")}
          type="url"
          inputMode="url"
          placeholder="https://"
          value={fields.website}
          maxLength={profileFieldMaxLength("website") * 2}
          readOnly={pending}
          onValueChange={(website) => change({ website })}
          error={problemText("website", shown.website)}
        />
        <ImageUrlField
          label={t("fields.profileImage")}
          hint={t("hints.image")}
          placeholder="https://"
          value={fields.profileImage}
          maxLength={profileFieldMaxLength("profileImage")}
          disabled={pending}
          upload={deps.upload}
          onValueChange={(profileImage) => change({ profileImage })}
          error={problemText("profileImage", shown.profileImage)}
        />
        <ImageUrlField
          label={t("fields.coverImage")}
          hint={t("hints.image")}
          placeholder="https://"
          value={fields.coverImage}
          maxLength={profileFieldMaxLength("coverImage")}
          disabled={pending}
          upload={deps.upload}
          onValueChange={(coverImage) => change({ coverImage })}
          error={problemText("coverImage", shown.coverImage)}
        />
      </div>
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {status ? (
        <p className="text-sm text-muted-foreground" role="status">
          {status}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2 pt-1">
        <Button variant="secondary" disabled={pending} nativeButton={false} render={<Link href={routes.user(initial.account)} />}>
          {t("cancel")}
        </Button>
        <Button variant="primary" loading={pending} disabled={unchanged && initial.baseValid} onClick={submit}>
          {t("save")}
        </Button>
      </div>
      <Dialog open={confirmingReset} onOpenChange={setConfirmingReset}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("reset.title")}</DialogTitle>
            <DialogDescription>{t("reset.body")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="secondary">{t("reset.cancel")}</Button>} />
            <Button variant="primary" onClick={confirmReset}>
              {t("reset.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function sameFields(a: ProfileFields, b: ProfileFields): boolean {
  return (Object.keys(a) as (keyof ProfileFields)[]).every((key) => a[key] === b[key]);
}
