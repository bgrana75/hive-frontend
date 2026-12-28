"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";

import { useRequireLogin } from "@/components/auth/use-require-login";
import type { Session } from "@/domain/session/session";
import { CommunityLink } from "@/components/community/community-link";
import { CommunityPicker } from "@/components/community/community-picker";
import { useJoinedCommunities } from "@/components/content/posting-provider";
import { MarkdownComposer } from "@/components/content/markdown-composer";
import { usePostingErrorMessage } from "@/components/content/use-posting-error";
import { useVideoUpload } from "@/components/content/use-video-upload";
import { CheckboxField } from "@/components/form/choice-field";
import { StackedField } from "@/components/form/field-parts";
import { TagsField } from "@/components/form/tags-field";
import { TextField } from "@/components/form/text-field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/config/routes";
import { toCommunityRef, type CommunityRef } from "@/domain/community/community";
import { MAX_TAG_LENGTH } from "@/domain/content/content";
import { postPermlink } from "@/domain/content/permlink";
import { submitPostingAction } from "@/domain/signing/posting.chain";
import {
  coverToSend,
  MAX_POST_TITLE_BYTES,
  parsePostTag,
  postCategory,
  postFormProblems,
  postTagLimit,
  type EditablePost,
  type PostInput,
} from "@/domain/post/post-operation";
import { postDigest } from "@/domain/post/post-publish";
import { videoBody } from "@/domain/media/video-upload";
import type { Draft } from "@/domain/draft/draft";

import { savePendingPost } from "./pending-post-store";
import { CoverChooser } from "./cover-chooser";
import { ComposerTemplatesMenu } from "@/components/draft/template-dialogs";
import { isBlankDraft } from "@/domain/draft/draft";

import { DraftSaveStatusLine } from "./draft-save-status";
import { DRAFT_SERVER, SHOW_ON_BLOG_DEFAULT, usePostDraft, useSyncedPostDraft, type DraftServer, type DraftSaveStatus, type PostDraft } from "./use-post-draft";

export type PostComposerProps = {
  /** The session's account (the author). */
  account: string;
} & (
  | {
      mode: "create";
      post?: undefined;
      community?: CommunityRef | null;
      /** A draft chosen from the drafts list (`?draft=`), read for the session's account. */
      draft?: Draft | null;
      /** A template to start a new post from (`?template=`), read for the session's account. */
      template?: Draft | null;
      /** The drafts' server side (tests and /dev/ui replace it). */
      draftServer?: DraftServer;
    }
  | { mode: "edit"; post: EditablePost; community?: undefined; draft?: undefined; template?: undefined; draftServer?: undefined }
);

const noSubscription = () => () => {};

/**
 * The post composer (`/submit`): the community (optional: none is a post on the author's blog) and,
 * apart from it, whether a community post also shows on the author's blog (checked by default; a post
 * outside communities always does), title, body (the shared markdown composer with the preview from
 * THE content renderer), tags, a draft on the device, and Post. Editing a post is the same form,
 * prefilled, with its place fixed and no blog choice (a published post's blog presence is a reblog). Both signing routes go
 * through `submitPostingAction` (the wallet signs, or the server for a server-signing session).
 * After sending, the post's page shows it as pending until HafSQL has it (pending-post.tsx).
 *
 * The draft lives in this device's storage, so the form renders in the browser only (a skeleton on
 * the server), never with a hydration mismatch.
 */
export function PostComposer(props: PostComposerProps) {
  const inBrowser = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  if (!inBrowser) return <PostComposerSkeleton />;
  return props.mode === "create" ? <CreateComposer {...props} /> : <EditComposer {...props} />;
}

const toDraftCommunity = (community: CommunityRef | null | undefined) => (community ? { name: community.name, title: community.title } : null);

function initialDraft(props: PostComposerProps): PostDraft {
  if (props.mode === "edit") {
    const { post } = props;
    return { title: post.title, body: post.body, tags: post.tags, community: toDraftCommunity(post.community), cover: post.cover, showOnBlog: SHOW_ON_BLOG_DEFAULT };
  }
  return { title: "", body: "", tags: [], community: toDraftCommunity(props.community), cover: null, showOnBlog: SHOW_ON_BLOG_DEFAULT };
}

/** What the form needs from its draft, kept on the server with a device copy (a new post) or on the device only (an edit). */
interface ComposerDraft {
  draft: PostDraft;
  update: (change: Partial<PostDraft>) => void;
  /** After sending. */
  clear: () => void;
  restored: boolean;
  /** A new post's draft: its id, save status and controls. */
  synced: {
    id: string;
    status: DraftSaveStatus;
    keptCopy: boolean;
    flush: () => void;
    newPost: () => void;
    /** Puts a template's fields in (`asNewPost`: in a new post, the current one stays a draft). */
    startFrom: (content: PostDraft, asNewPost: boolean) => void;
    server: DraftServer;
  } | null;
}

function CreateComposer(props: Extract<PostComposerProps, { mode: "create" }>) {
  const router = useRouter();
  const server = props.draftServer ?? DRAFT_SERVER;
  const synced = useSyncedPostDraft({ account: props.account, initial: initialDraft(props), open: props.draft ?? props.template ?? null, server });
  const newPost = () => {
    synced.newPost();
    // An opened draft or template is in the URL: the new post gets the plain composer address.
    if (props.draft || props.template) router.replace(routes.createPost());
  };
  const composer: ComposerDraft = {
    ...synced,
    synced: {
      ...synced,
      newPost,
      startFrom: (content, asNewPost) => {
        if (asNewPost) newPost();
        synced.replace(content);
      },
      server,
    },
  };
  return <PostComposerForm props={props} composer={composer} />;
}

function EditComposer(props: Extract<PostComposerProps, { mode: "edit" }>) {
  const local = usePostDraft(`post-edit:${props.account}/${props.post.permlink}`, initialDraft(props));
  return <PostComposerForm props={props} composer={{ ...local, synced: null }} />;
}

function PostComposerForm({ props, composer }: { props: PostComposerProps; composer: ComposerDraft }) {
  const { account, mode } = props;
  const t = useTranslations("PostComposer");
  const router = useRouter();
  const requireLogin = useRequireLogin();
  const messageOf = usePostingErrorMessage();
  const bodyId = useId();
  const { draft, update, clear, restored, synced } = composer;
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A new post keeps its permlink across retries: a retry after an unclear failure (the post may
  // have landed) then edits that post instead of publishing it twice.
  const permlink = useRef<string | null>(props.mode === "edit" ? props.post.permlink : null);
  const form = useRef<HTMLDivElement>(null);
  // A long video (docs/AUTH.md §9 "Video uploads"): uploaded while the post is written. An edit keeps
  // the video the post already carries (its block stays; the reward split is never sent again).
  const upload = useVideoUpload("long");
  const video = props.mode === "edit" ? (props.post.video ?? null) : upload.attachment;
  const thumbnail = video?.thumbnail ?? null;

  // A community named in the URL (`?community=`) wins over the draft's.
  const preselected = props.mode === "create" ? props.community : null;
  useEffect(() => {
    if (preselected && draft.community?.name !== preselected.name) update({ community: toDraftCommunity(preselected) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  const community = props.mode === "edit" ? props.post.community : draft.community ? toCommunityRef(draft.community.name, draft.community.title) : null;
  const communityName = community?.name ?? null;
  const tagLimit = postTagLimit(communityName);
  const problems = postFormProblems({ mode, title: draft.title, tags: draft.tags, community: communityName });
  const hasProblems = Object.keys(problems).length > 0;
  const shown = tried ? problems : {};

  const change = (next: Partial<PostDraft>) => {
    update(next);
    if (error) setError(null);
  };

  const send = async (session: Session) => {
    setTried(true);
    if (hasProblems || pending) return;
    const title = draft.title.trim();
    const target = (permlink.current ??= postPermlink(title));
    const category = props.mode === "edit" ? props.post.category : postCategory(communityName, draft.tags);
    if (category === null) return;
    const input: PostInput = {
      mode,
      permlink: target,
      title,
      body: draft.body,
      tags: draft.tags,
      community: communityName,
      category,
      cover: coverToSend(draft.body, draft.cover, thumbnail),
      ...(video ? { video } : {}),
      ...(mode === "create" ? { showOnBlog: communityName !== null && draft.showOnBlog } : {}),
    };
    // What the chain will hold (a video post's body leads with its player): the pending view matches it.
    const sentBody = video ? videoBody(session.account, video.asset, input.body) : input.body;
    setPending(true);
    setError(null);
    const result = await submitPostingAction(session, mode === "create" ? "post" : "editPost", input);
    if (!result.ok) {
      setPending(false);
      if (result.error === "permlink-taken" && mode === "create") permlink.current = null;
      setError(result.error === "rate-limited" && mode === "create" ? t("errors.rateLimited") : messageOf(result.error, mode === "create" ? "post" : "edit"));
      return;
    }
    const url = routes.post(session.account, target);
    savePendingPost(url, {
      mode,
      author: session.account,
      permlink: target,
      title,
      body: sentBody,
      tags: input.tags,
      community: toDraftCommunity(community),
      digest: await postDigest(title, sentBody),
      sentAt: Date.now(),
      ...(synced ? { draftId: synced.id } : {}),
    });
    clear();
    upload.reset();
    router.push(url);
  };
  // The form's own checks first, so a logged-out writer sees them before the login dialog.
  const submit = () => {
    setTried(true);
    if (!hasProblems) requireLogin("post", (session) => void send(session))();
    // Take the writer to the first field that needs attention (it may be off screen on a phone).
    else requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  };

  const parseTag = (text: string) => {
    const parsed = parsePostTag(text);
    if (parsed === null) return null;
    return parsed.ok ? { ok: true as const, value: parsed.tag } : { ok: false as const, message: t(`tagProblems.${parsed.problem}`, { max: MAX_TAG_LENGTH }) };
  };

  return (
    <Card ref={form} as="section" padding="lg" flushOnPhone aria-labelledby="composer-title" data-slot="post-composer">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h1 id="composer-title" className="font-display text-xl font-semibold">
          {mode === "create" ? t("titleCreate") : t("titleEdit")}
        </h1>
        {synced ? (
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={routes.drafts()} />}>
              {t("drafts.list")}
            </Button>
            <Button variant="ghost" size="sm" disabled={pending} onClick={synced.newPost}>
              {t("drafts.newPost")}
            </Button>
            <ComposerTemplatesMenu content={draft} blank={isBlankDraft(draft)} disabled={pending} server={synced.server} onStart={synced.startFrom} />
          </div>
        ) : null}
      </div>
      {synced ? <DraftSaveStatusLine status={synced.status} /> : null}
      {synced?.keptCopy ? (
        <p role="status" className="rounded-lg bg-muted px-3 py-2 text-[13px] text-muted-foreground">
          {t("drafts.keptCopy")}
        </p>
      ) : null}
      {restored && synced === null ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-[13px] text-muted-foreground" role="status">
          {t("draftRestored")}
          <Button variant="ghost" size="sm" disabled={pending} onClick={clear}>
            {t("discardDraft")}
          </Button>
        </div>
      ) : null}
      <div className="flex flex-col gap-4 pt-1" onBlur={synced?.flush}>
        {props.mode === "edit" ? (
          <div className="flex flex-col gap-2">
            <Label>{t("community")}</Label>
            <p className="flex flex-wrap items-center gap-2 text-sm">
              {community ? <CommunityLink community={community} /> : <span className="font-medium">{t("noCommunity")}</span>}
              <span className="text-[13px] text-muted-foreground">{t("communityLocked")}</span>
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <StackedField label={t("community")}>
              {(field) => (
                <PostCommunityPicker
                  id={field.controlId}
                  account={account}
                  value={community}
                  disabled={pending}
                  onChange={(next) => change({ community: toDraftCommunity(next) })}
                />
              )}
            </StackedField>
            <CheckboxField
              label={t("showOnBlog")}
              hint={communityName === null ? t("showOnBlogAlways") : t("showOnBlogHint")}
              checked={communityName === null || draft.showOnBlog}
              disabled={pending || communityName === null}
              onCheckedChange={(showOnBlog) => change({ showOnBlog })}
            />
          </div>
        )}
        <TextField
          label={t("title")}
          placeholder={t("titlePlaceholder")}
          value={draft.title}
          onValueChange={(title) => change({ title })}
          readOnly={pending}
          required
          error={shown.title === "empty" ? t("errors.titleEmpty") : shown.title === "too-long" ? t("errors.titleTooLong", { max: MAX_POST_TITLE_BYTES }) : undefined}
        />
        <div className="flex flex-col gap-2">
          <Label htmlFor={bodyId}>{t("body")}</Label>
          <MarkdownComposer
            id={bodyId}
            variant="post"
            value={draft.body}
            onChange={(body) => change({ body })}
            onSubmit={submit}
            onCancel={() => router.push(props.mode === "edit" ? routes.post(account, props.post.permlink) : routes.home())}
            submitLabel={mode === "create" ? t("submit") : t("submitEdit")}
            placeholder={t("bodyPlaceholder")}
            label={t("body")}
            pending={pending}
            error={error}
            video={props.mode === "create" ? upload : null}
            beforeActions={
              <>
                <CoverChooser body={draft.body} thumbnail={thumbnail} cover={draft.cover} onChange={(cover) => change({ cover })} disabled={pending} />
                <TagsField
                  label={t("tags")}
                  hint={communityName === null ? t("tagsHintBlog", { max: tagLimit }) : t("tagsHintCommunity", { max: tagLimit })}
                  placeholder={t("tagsPlaceholder")}
                  values={draft.tags}
                  onChange={(tags) => change({ tags })}
                  parse={parseTag}
                  max={tagLimit}
                  removeLabel={(tag) => t("removeTag", { tag })}
                  disabled={pending}
                  required={mode === "create" && communityName === null}
                  error={shown.tags === "required" ? t("errors.tagsRequired") : shown.tags === "too-many" ? t("errors.tagsTooMany", { max: tagLimit }) : undefined}
                />
                {tried && hasProblems ? (
                  <p role="alert" className="text-[13px] font-medium text-destructive">
                    {t("errors.summary")}
                  </p>
                ) : null}
              </>
            }
          />
        </div>
      </div>
    </Card>
  );
}

/** The composer's frame while it loads in the browser. */
export function PostComposerSkeleton() {
  return (
    <Card as="section" padding="lg" flushOnPhone aria-busy>
      <Skeleton className="h-7 w-48" />
      <div className="flex flex-col gap-4 pt-1">
        <Skeleton className="h-10 w-full rounded-full" />
        <Skeleton className="h-10 w-full rounded-full" />
        <Skeleton className="h-80 w-full" />
        <Skeleton className="h-10 w-full rounded-full" />
      </div>
    </Card>
  );
}

/** The post's community: the picker over the author's joined communities (loaded only while it is shown), "No community" first. */
function PostCommunityPicker(props: { id: string; account: string; value: CommunityRef | null; disabled: boolean; onChange: (community: CommunityRef | null) => void }) {
  const t = useTranslations("PostComposer");
  const joined = useJoinedCommunities();
  return <CommunityPicker {...props} joined={joined} none={{ label: t("noCommunity"), detail: t("noCommunityDetail") }} />;
}
