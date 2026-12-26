"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { useSession } from "@/components/auth/session-provider";
import { useJoinedCommunities } from "@/components/content/posting-provider";
import { usePostingError } from "@/components/content/use-posting-error";
import { CommunityPicker } from "@/components/community/community-picker";
import { StackedField } from "@/components/form/field-parts";
import { TextareaField } from "@/components/form/textarea-field";
import { useNavigate } from "@/components/shell/use-navigate";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { crossPostPermlink, MAX_CROSS_POST_MESSAGE_LENGTH } from "@/config/cross-post";
import { routes } from "@/config/routes";
import type { CommunityRef } from "@/domain/community/community";
import { crossPostTargetProblem, type CrossPostInput, type CrossPostProblem } from "@/domain/cross-post/cross-post";
import { checkCrossPost } from "@/domain/cross-post/cross-post.actions";
import type { PostSummary } from "@/domain/post/post";
import { submitPostingAction } from "@/domain/signing/posting.chain";

/** The post to cross-post; `community` (where it already is) may be left out when unknown: the server checks it. */
export type CrossPostTarget = Pick<PostSummary, "author" | "permlink" | "title"> & Partial<Pick<PostSummary, "community">>;

type Step = "idle" | "checking" | "sending";
/** What stops the cross-post: the shared rule's problem, or the check that could not be asked. */
type Shown = CrossPostProblem | "check-failed";

export type CrossPostDialogProps = {
  /** The post to cross-post (the original, also when the card stands for a cross-post of it). */
  post: CrossPostTarget;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Test seams; the app uses the real check and the one posting switch. */
  deps?: { check?: typeof checkCrossPost; send?: typeof submitPostingAction };
};

/**
 * "Cross-post to a community": the target (the shared CommunityPicker over the viewer's joined
 * communities, any community by search, no blog choice), an optional short message, and a review line
 * saying what will be posted and that the cross-post earns nothing (the convention declines its
 * payout). Sending asks the server's check first (`checkCrossPost`: both routes), then goes through
 * the one posting switch (`submitPostingAction`, action `crossPost`); refusals show in place,
 * posting errors through `usePostingError`. Open it only for a logged-in viewer (`useCrossPost`).
 */
export function CrossPostDialog({ post, open, onOpenChange, deps = {} }: CrossPostDialogProps) {
  const t = useTranslations("CrossPost");
  const session = useSession();
  const joined = useJoinedCommunities();
  const showError = usePostingError();
  const { navigate } = useNavigate();
  const [community, setCommunity] = useState<CommunityRef | null>(null);
  const [message, setMessage] = useState("");
  const [step, setStep] = useState<Step>("idle");
  const [shown, setShown] = useState<Shown | null>(null);
  const reviewId = useId();
  const busy = step !== "idle";
  const account = session?.account ?? "";

  const local = community ? crossPostTargetProblem(post.community?.name ?? null, community.name) : null;
  const problem: Shown | null = local ?? shown;
  // Shown under the community field: every refusal is about this post going to that community.
  const problemText = problem === null ? undefined : problem === "check-failed" ? t("checkFailed") : t(`problems.${problem}`);

  const close = (next: boolean) => {
    if (busy) return;
    onOpenChange(next);
    if (!next) {
      setCommunity(null);
      setMessage("");
      setShown(null);
    }
  };

  const submit = async () => {
    if (!session || !community || local) return;
    const input: CrossPostInput = { author: post.author.name, permlink: post.permlink, title: post.title, community: community.name, message: message.trim() };
    setShown(null);
    setStep("checking");
    const check = await (deps.check ?? checkCrossPost)(input);
    if (!check.success || check.data.problem) {
      setShown(check.success ? check.data.problem : "check-failed");
      setStep("idle");
      return;
    }
    setStep("sending");
    const result = await (deps.send ?? submitPostingAction)(session, "crossPost", input);
    setStep("idle");
    if (!result.ok) {
      showError(result.error, "crossPost");
      return;
    }
    const url = routes.post(session.account, crossPostPermlink(post.permlink, community.name));
    toast.success(t("done", { community: community.title }), { action: { label: t("view"), onClick: () => navigate(url) } });
    close(false);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <StackedField label={t("community")} hint={t("communityHint")} error={problemText}>
            {(field) => (
              <CommunityPicker
                id={field.controlId}
                aria-describedby={field.describedBy}
                account={account}
                joined={joined}
                required
                value={community}
                disabled={busy}
                onChange={(next) => {
                  setCommunity(next);
                  setShown(null);
                }}
              />
            )}
          </StackedField>
          <TextareaField
            label={t("message")}
            hint={t("messageHint", { max: MAX_CROSS_POST_MESSAGE_LENGTH })}
            value={message}
            maxLength={MAX_CROSS_POST_MESSAGE_LENGTH}
            rows={3}
            disabled={busy}
            onChange={(event) => setMessage(event.target.value)}
          />
          <div id={reviewId} className="flex flex-col gap-1.5 text-sm" data-slot="cross-post-review" aria-live="polite">
            <p>
              {community
                ? t("review", { account, title: post.title, community: community.title, author: post.author.name })
                : t("reviewEmpty")}
            </p>
            <p className="text-muted-foreground">{t("rewards")}</p>
          </div>
        </div>
        <DialogFooter>
          <DialogClose disabled={busy} render={<Button variant="secondary">{t("cancel")}</Button>} />
          <Button variant="primary" loading={busy} disabled={!community || local !== null} aria-describedby={reviewId} onClick={() => void submit()}>
            {t("confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
