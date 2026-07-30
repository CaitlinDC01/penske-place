import { NextResponse } from "next/server";
import {
  createSession,
  createUser,
  sameOrigin,
  SESSION_COOKIE,
  validSetupCode,
} from "@/lib/auth";
import { databaseConfigured } from "@/lib/db";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 403 });
  }
  if (!databaseConfigured()) {
    return NextResponse.json(
      { error: "Cloud syncing has not been connected yet." },
      { status: 503 },
    );
  }

  try {
    const body = (await request.json()) as {
      displayName?: string;
      email?: string;
      password?: string;
      setupCode?: string;
    };
    const displayName = body.displayName?.trim() || "";
    const email = body.email?.trim() || "";
    const password = body.password || "";
    const setupCode = body.setupCode || "";

    if (!displayName || !email.includes("@")) {
      return NextResponse.json(
        { error: "Enter a name and valid email address." },
        { status: 400 },
      );
    }
    if (password.length < 8) {
      return NextResponse.json(
        { error: "Use a password with at least eight characters." },
        { status: 400 },
      );
    }
    if (!validSetupCode(setupCode)) {
      return NextResponse.json(
        { error: "That invitation code is not correct." },
        { status: 403 },
      );
    }

    const user = await createUser({ displayName, email, password });
    if (!user) {
      return NextResponse.json(
        { error: "Cassie’s private account has already been created." },
        { status: 409 },
      );
    }
    const session = await createSession(user.id);
    const response = NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        displayName: user.display_name,
      },
    });
    response.cookies.set(SESSION_COOKIE, session.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      expires: session.expiresAt,
    });
    return response;
  } catch {
    return NextResponse.json(
      { error: "The account could not be created. Please try again." },
      { status: 500 },
    );
  }
}
