import { Input as InputPrimitive } from "@base-ui/react/input";
import { cn } from "cn";

import { CONTROL_SIZE, FIELD_SURFACE } from "@/components/ui/control";

export type InputProps = Omit<InputPrimitive.Props, "className" | "size"> & {
  /** Placement only (margins, flex, width). */
  className?: string;
};

/** Single-line text entry. Use the field wrappers in src/components/form for label, hint and error. */
export function Input({ className, type = "text", ...props }: InputProps) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(FIELD_SURFACE, CONTROL_SIZE.md.height, "rounded-full px-4", className)}
      {...props}
    />
  );
}
