import { NextResponse, type NextRequest } from "next/server";
import { createMiddlewareClient } from "@/lib/supabase/middleware";

// Routes guarded by role. Anything not listed is public.
const COUNSELLOR_PREFIX = "/admin";
const STUDENT_PREFIX = "/dashboard";

export async function middleware(request: NextRequest) {
  const { supabase, response } = createMiddlewareClient(request);

  const { pathname } = request.nextUrl;
  const isAdminPath = pathname.startsWith(COUNSELLOR_PREFIX);
  const isDashPath = pathname.startsWith(STUDENT_PREFIX);

  if (!isAdminPath && !isDashPath) return response;

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  const role = profile?.role ?? "student";

  if (isAdminPath && role !== "counsellor") {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }
  if (isDashPath && role === "counsellor") {
    return NextResponse.redirect(new URL("/admin", request.url));
  }

  return response;
}

export const config = {
  matcher: ["/admin/:path*", "/dashboard/:path*"],
};
