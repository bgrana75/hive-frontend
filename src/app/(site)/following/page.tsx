import { redirect } from "next/navigation";

import { routes } from "@/config/routes";

/** The left navigation's "Following" entry: the Following tab of the home feed. */
export default function Page() {
  redirect(routes.postsFeed("following"));
}
