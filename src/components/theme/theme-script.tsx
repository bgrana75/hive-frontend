import { InlineScript } from "./inline-script";
import { THEME_SCRIPT } from "./theme";

/** Put in <head> of the root layout: applies the remembered theme before the first paint. */
export function ThemeScript() {
  return <InlineScript html={THEME_SCRIPT} />;
}
