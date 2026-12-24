import { useTranslations } from "next-intl";
import { useId, type ReactNode } from "react";

import { Label } from "@/components/ui/label";

/** What every field wrapper accepts besides its control's own props. */
export type FieldTextProps = {
  /** The visible label. */
  label: string;
  /** Help text under the control. */
  hint?: string;
  /** Error message; when present the control is marked invalid and described by it. */
  error?: string;
};

export type FieldIds = {
  controlId: string;
  labelId: string;
  /** Pass as aria-describedby to the control (hint and error ids, or undefined). */
  describedBy: string | undefined;
  invalid: boolean;
};

/** The ids that tie a label, control, hint and error together. One place for the wiring. */
export function useFieldIds(hint: string | undefined, error: string | undefined): FieldIds & { hintId: string; errorId: string } {
  const base = useId();
  const hintId = `${base}-hint`;
  const errorId = `${base}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined;
  return { controlId: `${base}-control`, labelId: `${base}-label`, hintId, errorId, describedBy, invalid: Boolean(error) };
}

export function FieldHint({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} data-slot="field-hint" className="text-[13px] leading-snug text-muted-foreground">
      {children}
    </p>
  );
}

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} data-slot="field-error" className="text-[13px] leading-snug font-medium text-destructive">
      {children}
    </p>
  );
}

export function RequiredMark() {
  const t = useTranslations("UI.field");
  return (
    <span aria-hidden className="text-muted-foreground">
      {t("requiredMark")}
    </span>
  );
}

/**
 * Label above, control, then hint and error: the layout of every text-like field.
 * `children` receives the ids to spread onto the control.
 */
export function StackedField({
  label,
  hint,
  error,
  required,
  labelFor = true,
  labelledBy,
  children,
}: FieldTextProps & {
  required?: boolean;
  /** False for controls that are not labelable elements (Select's trigger uses aria-labelledby). */
  labelFor?: boolean;
  /**
   * The id of a visible heading that already names the control (a settings card's title): the
   * field then shows no label of its own, so the same word is not printed twice, and the control is
   * named by that heading. Only for controls named with aria-labelledby (`labelFor` false).
   */
  labelledBy?: string;
  children: (ids: FieldIds) => ReactNode;
}) {
  const own = useFieldIds(hint, error);
  const ids = labelledBy ? { ...own, labelId: labelledBy } : own;
  return (
    <div data-slot="field" data-invalid={ids.invalid || undefined} className="flex w-full flex-col gap-2">
      {labelledBy ? null : (
        <Label id={ids.labelId} htmlFor={labelFor ? ids.controlId : undefined}>
          {label}
          {required ? <RequiredMark /> : null}
        </Label>
      )}
      {children(ids)}
      {hint ? <FieldHint id={ids.hintId}>{hint}</FieldHint> : null}
      {error ? <FieldError id={ids.errorId}>{error}</FieldError> : null}
    </div>
  );
}
