import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { databaseConfigured } from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  if (!databaseConfigured()) {
    return NextResponse.json(
      { error: "Cloud syncing has not been connected yet." },
      { status: 503 },
    );
  }
  try {
    const user = await currentUser();
    return NextResponse.json({ user });
  } catch {
    return NextResponse.json(
      { error: "Cloud syncing is temporarily unavailable." },
      { status: 503 },
    );
  }
}
