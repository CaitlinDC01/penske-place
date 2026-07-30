import { NextResponse } from "next/server";
import {
  createSession,
  findUserByEmail,
  sameOrigin,
  SESSION_COOKIE,
  verifyPassword,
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
      email?: string;
      password?: string;
    };
    const user = await findUserByEmail(body.email || "");
    if (
      !user ||
      !(await verifyPassword(
        body.password || "",
        user.password_salt,
        user.password_hash,
      ))
    ) {
      return NextResponse.json(
        { error: "The email or password is incorrect." },
        { status: 401 },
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
      { error: "Sign-in is temporarily unavailable." },
      { status: 500 },
    );
  }
}
