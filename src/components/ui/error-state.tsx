"use client";

import { catchError, type ErrorInfo } from "next/error";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { ErrorIcon } from "@/components/ui/icons";

export type ErrorStateProps = {
  title: string;
  description?: string;
  /** Usually a "Try again" button. */
  action?: ReactNode;
};

/** What a data view shows when loading it failed. The error counterpart of EmptyState. */
export function ErrorState({ title, description, action }: ErrorStateProps) {
  return (
    <div
      role="alert"
      data-slot="error-state"
      className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border px-6 py-10 text-center text-balance"
    >
      <span className="flex size-11 items-center justify-center rounded-full bg-muted text-destructive">
        <ErrorIcon aria-hidden className="size-5" />
      </span>
      <p className="text-base font-semibold">{title}</p>
      {description ? <p className="max-w-sm text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}

function ErrorFallback({ title, description }: { title: string; description?: string }, { retry }: ErrorInfo) {
  return <ErrorFallbackView title={title} description={description} retry={retry} />;
}

function ErrorFallbackView({ title, description, retry }: { title: string; description?: string; retry: () => void }) {
  const t = useTranslations("UI.error");
  return (
    <ErrorState
      title={title}
      description={description}
      action={
        <Button variant="secondary" onClick={() => retry()}>
          {t("retry")}
        </Button>
      }
    />
  );
}

/**
 * The same failure state for a data view that caught an expected failure itself (a source that
 * cannot answer now) instead of throwing it: nothing is thrown or logged as a render error, and
 * "Try again" re-renders the route. Pass translated strings.
 */
export function RetryErrorState({ title, description }: { title: string; description?: string }) {
  const router = useRouter();
  return <ErrorFallbackView title={title} description={description} retry={() => router.refresh()} />;
}

/**
 * An error boundary around one data view (Next.js `catchError`): when a child throws, shows
 * ErrorState with `title`, `description` and "Try again" (which re-renders the route), and the
 * rest of the page keeps working. Pass translated strings.
 */
export const ErrorBoundary = catchError(ErrorFallback);
