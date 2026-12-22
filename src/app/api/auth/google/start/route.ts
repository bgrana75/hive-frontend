import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";

import { routes } from "@/config/routes";
import { startGoogleSignIn } from "@/domain/session/google-sign-in.data";

/**
 * GET /api/auth/google/start?next=/path — starts Google sign-in (docs/AUTH.md §9): sets the
 * short-lived sign-in cookie and sends the browser to Google. Also the "confirm with Google" step
 * before linking, unlinking or granting (a fresh sign-in).
 */
export async function GET(request: NextRequest) {
  const result = await startGoogleSignIn(request.nextUrl.searchParams.get("next"));
  redirect(result.ok ? result.url : routes.googleSignInFailed(result.error));
}
