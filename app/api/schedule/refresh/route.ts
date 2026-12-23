import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { SCHEDULE_TAG } from "@/lib/schedule/source";

// "Refresh" on the Course Schedule: drop the cached website feed so the next render
// reads the schedule pages' latest published data. Signed-in staff only (middleware).
export async function POST() {
  revalidateTag(SCHEDULE_TAG);
  return NextResponse.json({ ok: true });
}
