"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { MissingNotice } from "@/components/shell/missing-notice";

const ReportMissing = createContext<(missing: boolean) => void>(() => undefined);

/**
 * Every profile page's body (card and section), hidden behind the one `MissingNotice` while a header
 * the reader's browser read says the account does not exist (docs/HAFSQL_NOTES.md §20). The body
 * stays mounted, so the next account's header reports again. Server headers never report, so for
 * them it only passes its children through.
 */
export function ProfileMissingBoundary({ children }: { children: ReactNode }) {
  const [missing, setMissing] = useState(false);
  return (
    <>
      {missing ? <MissingNotice kind="account" setsTitle /> : null}
      <div className={missing ? "hidden" : "contents"}>
        <ReportMissing value={setMissing}>{children}</ReportMissing>
      </div>
    </>
  );
}

/** Reports whether the account of a browser-read header exists (once read: not while loading). */
export function useReportMissingProfile(missing: boolean | null): void {
  const report = useContext(ReportMissing);
  useEffect(() => {
    if (missing !== null) report(missing);
  }, [missing, report]);
}
