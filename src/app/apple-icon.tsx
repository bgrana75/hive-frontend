import { appIconResponse } from "@/components/brand/app-icon";
import { APP_ICONS } from "@/components/brand/app-icons";

/** The iOS home screen icon, drawn by the one app icon (src/components/brand/app-icon.tsx). Built once, at build time. */
export const size = { width: APP_ICONS.apple.size, height: APP_ICONS.apple.size };
export const contentType = "image/png";

export default function AppleIcon() {
  return appIconResponse("apple");
}
