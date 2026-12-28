"use client";

import { useTranslations } from "next-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckIcon } from "@/components/ui/icons";

/**
 * The vote control of a governance row (a witness, a proposal): "Vote" / "Remove vote", disabled
 * while the viewer's votes are unknown or the chain would refuse it (the card above says why).
 * `kind` picks the words (`Governance.witnesses` / `Governance.proposals`); `name` fills the labels.
 */
export function GovernanceVoteButton({
  kind,
  voted,
  disabled,
  values,
  onPress,
}: {
  kind: "witnesses" | "proposals";
  voted: boolean;
  disabled: boolean;
  values: { name?: string; id?: number };
  onPress: () => void;
}) {
  const t = useTranslations(`Governance.${kind}`);
  const label = voted ? t("unvoteLabel", values) : t("voteLabel", values);
  return (
    <Button size="sm" variant={voted ? "ghost" : "secondary"} disabled={disabled} aria-label={label} onClick={onPress}>
      {voted ? t("unvote") : t("vote")}
    </Button>
  );
}

/** "Your vote" beside a row's name. */
export function VotedBadge({ kind }: { kind: "witnesses" | "proposals" }) {
  const t = useTranslations(`Governance.${kind}`);
  return (
    <Badge variant="primary">
      <CheckIcon aria-hidden />
      {t("voted")}
    </Badge>
  );
}
