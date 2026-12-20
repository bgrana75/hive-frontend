import { Input as InputPrimitive } from "@base-ui/react/input";
import { cn } from "cn";

import { CONTROL_SIZE, FIELD_SURFACE } from "@/components/ui/control";
import { SearchIcon } from "@/components/ui/icons";

export type SearchBoxProps = Omit<InputPrimitive.Props, "className" | "size" | "type"> & {
  /** Accessible name. Search boxes have no visible label, so this is required. */
  label: string;
  /** Placement only (margins, flex, width). */
  className?: string;
};

/** A pill-shaped search field with a leading icon. Submitting is the parent form's job. */
export function SearchBox({ label, className, ...props }: SearchBoxProps) {
  return (
    <div data-slot="search-box" className={cn("relative flex w-full min-w-0 items-center", className)}>
      <SearchIcon aria-hidden className="pointer-events-none absolute left-3.5 size-[18px] text-muted-foreground" />
      <InputPrimitive
        type="search"
        aria-label={label}
        className={cn(FIELD_SURFACE, CONTROL_SIZE.md.height, "rounded-full pr-4 pl-10 [&::-webkit-search-cancel-button]:hidden")}
        {...props}
      />
    </div>
  );
}
