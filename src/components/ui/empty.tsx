import type { ReactNode } from "react";

import { EmptyIcon, type IconComponent } from "@/components/ui/icons";

export type EmptyStateProps = {
  title: string;
  description?: string;
  /** Defaults to the inbox icon. */
  icon?: IconComponent;
  /** Usually one Button that helps the user move on. */
  action?: ReactNode;
};

/** What a list or view shows when it has nothing to show. Required for every data view. */
export function EmptyState({ title, description, icon: Icon = EmptyIcon, action }: EmptyStateProps) {
  return (
    <div
      data-slot="empty-state"
      className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border px-6 py-10 text-center text-balance"
    >
      <span className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon aria-hidden className="size-5" />
      </span>
      <p className="text-base font-semibold">{title}</p>
      {description ? <p className="max-w-sm text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}
