import { DOCUMENT_SCRIPTS } from "@/components/shell/document-scripts";
import { THEME_BAR_COLOUR } from "@/config/theme-colours";

import { InlineScript } from "./inline-script";
import { DEFAULT_THEME, THEME_COLOR_META } from "./theme";

/**
 * Put in <head> of the root layout: the theme-color meta (the default theme's bar colour), then
 * the script that applies the remembered theme, and its bar colour, before the first paint. The
 * meta comes first so the script finds it; its content may change before hydration.
 */
export function ThemeScript() {
  return (
    <>
      <meta name={THEME_COLOR_META} content={THEME_BAR_COLOUR[DEFAULT_THEME]} suppressHydrationWarning />
      <InlineScript html={DOCUMENT_SCRIPTS.theme} />
    </>
  );
}
