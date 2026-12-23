import { appIconResponse } from "@/components/brand/app-icon";
import { APP_ICONS } from "@/components/brand/app-icons";

/** The browser tab icon, drawn by the one app icon (src/components/brand/app-icon.tsx). Built once, at build time. */
export const size = { width: APP_ICONS.favicon.size, height: APP_ICONS.favicon.size };
export const contentType = "image/png";

export default function Icon() {
  return appIconResponse("favicon");
}
