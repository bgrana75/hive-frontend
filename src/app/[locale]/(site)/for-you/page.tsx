import { redirect } from "next/navigation";

import { routes } from "@/config/routes";

/** The left navigation's "For you" entry, and old links to it: the For you tab of the home feed. */
export default function Page() {
  redirect(routes.postsFeed("for-you"));
}
