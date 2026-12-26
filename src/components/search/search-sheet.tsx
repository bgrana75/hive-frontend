"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { SearchIcon } from "@/components/ui/icons";

import { SearchCombobox } from "./search-combobox";

/**
 * Phones: the top bar's search button opens a full-width sheet from the top edge (above the
 * keyboard) with the same search box and suggestions as the desktop top bar, focused. Choosing a
 * suggestion or searching closes it; Escape or the close button too.
 */
export function SearchSheetButton() {
  const t = useTranslations("Search.sheet");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* Icon only, so a tooltip names it (the button keeps its own label). */}
      <Tooltip>
        <TooltipTrigger
          render={
            <DialogTrigger render={<Button variant="ghost" size="icon" label={t("open")} />}>
              <SearchIcon />
            </DialogTrigger>
          }
        />
        <TooltipContent side="bottom">{t("open")}</TooltipContent>
      </Tooltip>
      <DialogContent placement="top" aria-label={t("title")}>
        <div className="pr-10">
          <SearchCombobox autoFocus onNavigate={() => setOpen(false)} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
