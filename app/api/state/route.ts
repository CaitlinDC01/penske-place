import { NextResponse } from "next/server";
import { currentUser, sameOrigin } from "@/lib/auth";
import { databaseConfigured, ensureSchema, sql } from "@/lib/db";

export const runtime = "nodejs";

function unavailable() {
  return NextResponse.json(
    { error: "Cloud syncing is unavailable." },
    { status: 503 },
  );
}

export async function GET() {
  if (!databaseConfigured()) return unavailable();
  try {
    const user = await currentUser();
    if (!user) {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }
    await ensureSchema();
    const query = sql();
    const rows = (await query`
      SELECT data, revision, updated_at
      FROM penske_states
      WHERE user_id = ${user.id}
      LIMIT 1
    `) as { data: unknown; revision: string; updated_at: string }[];
    const state = rows[0];
    return NextResponse.json({
      data: state?.data || null,
      revision: state ? Number(state.revision) : 0,
      updatedAt: state?.updated_at || null,
    });
  } catch {
    return unavailable();
  }
}

export async function PUT(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 403 });
  }
  if (!databaseConfigured()) return unavailable();
  try {
    const user = await currentUser();
    if (!user) {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }
    const raw = await request.text();
    if (raw.length > 4_000_000) {
      return NextResponse.json(
        { error: "The app data is too large to sync." },
        { status: 413 },
      );
    }
    const body = JSON.parse(raw) as {
      data?: Record<string, unknown>;
      baseRevision?: number;
    };
    if (
      !body.data ||
      typeof body.data !== "object" ||
      typeof body.data.version !== "number"
    ) {
      return NextResponse.json({ error: "Invalid app data." }, { status: 400 });
    }

    await ensureSchema();
    const query = sql();
    const baseRevision = Number(body.baseRevision || 0);
    let rows: { revision: string; updated_at: string }[] = [];

    if (baseRevision === 0) {
      rows = (await query`
        INSERT INTO penske_states (user_id, data, revision)
        VALUES (${user.id}, ${JSON.stringify(body.data)}::jsonb, 1)
        ON CONFLICT (user_id) DO NOTHING
        RETURNING revision, updated_at
      `) as { revision: string; updated_at: string }[];
    } else {
      rows = (await query`
        UPDATE penske_states
        SET
          data = ${JSON.stringify(body.data)}::jsonb,
          revision = revision + 1,
          updated_at = NOW()
        WHERE user_id = ${user.id}
          AND revision = ${baseRevision}
        RETURNING revision, updated_at
      `) as { revision: string; updated_at: string }[];
    }

    if (!rows[0]) {
      const cloudRows = (await query`
        SELECT data, revision, updated_at
        FROM penske_states
        WHERE user_id = ${user.id}
        LIMIT 1
      `) as { data: unknown; revision: string; updated_at: string }[];
      const cloud = cloudRows[0];
      return NextResponse.json(
        {
          error: "A newer cloud copy is available.",
          data: cloud?.data || null,
          revision: cloud ? Number(cloud.revision) : 0,
          updatedAt: cloud?.updated_at || null,
        },
        { status: 409 },
      );
    }

    return NextResponse.json({
      ok: true,
      revision: Number(rows[0].revision),
      updatedAt: rows[0].updated_at,
    });
  } catch {
    return unavailable();
  }
}
