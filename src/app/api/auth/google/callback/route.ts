import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";

import { routes } from "@/config/routes";
import { completeGoogleSignIn } from "@/domain/session/google-sign-in.data";

/**
 * GET /api/auth/google/callback — Google's redirect back (the OAuth redirect URI). Verifies and
 * starts the Google session, then goes on: to `next` when a Hive account is linked, to the
 * settings page ("link your Hive account") when not, to the login page with the reason on failure.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const result = await completeGoogleSignIn({ code: params.get("code"), state: params.get("state"), error: params.get("error") });
  redirect(result.ok ? result.next : routes.googleSignInFailed(result.error));
}
