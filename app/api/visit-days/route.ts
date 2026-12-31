import { NextRequest } from "next/server";
import { extractUser } from "@/app/api/request";
import { jsonResponse } from "@/app/api/response";
import { isVisitDate } from "@/app/lib/visits/dates";
import { appPrisma } from "@/app/utils/db";

export async function GET(request: NextRequest) {
  const user = extractUser(request);
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) return jsonResponse({ code: 401, message: "Unauthorized" });
  const rows = await appPrisma.visitDay.findMany({
    where: { user_id: user.id },
    select: { date: true },
    orderBy: { date: "asc" },
  });
  return jsonResponse({ data: { userId: String(user.id), dates: rows.map((row) => row.date) } });
}

export async function POST(request: NextRequest) {
  const user = extractUser(request);
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) return jsonResponse({ code: 401, message: "Unauthorized" });
  let body: unknown;
  try { body = await request.json(); } catch { return jsonResponse({ code: 422, message: "Invalid request" }); }
  if (!body || typeof body !== "object" || !("dates" in body) || !Array.isArray(body.dates) ||
      body.dates.length > 366 || !body.dates.every(isVisitDate)) {
    return jsonResponse({ code: 422, message: "Invalid visit dates" });
  }
  if (!("userId" in body) || body.userId !== String(user.id)) return jsonResponse({ code: 409, message: "Account changed" });
  const dates = [...new Set(body.dates as string[])];
  if (dates.length) {
    await appPrisma.visitDay.createMany({
      data: dates.map((date) => ({ user_id: user.id, date })),
      skipDuplicates: true,
    });
  }
  return jsonResponse({ data: { accepted: dates } });
}
