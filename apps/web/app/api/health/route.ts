import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@chipin/core";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await getDb().execute(sql`select 1`);
    return NextResponse.json({ ok: true, service: "web", time: new Date().toISOString() });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "database unavailable" },
      { status: 503 },
    );
  }
}
