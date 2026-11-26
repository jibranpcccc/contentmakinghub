import { NextResponse } from "next/server";
import { getGroqKeys } from "@/lib/groq";
import { getMistralKeys } from "@/lib/mistral";

export const runtime = "edge";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const provider = url.searchParams.get("provider") || "groq";

  if (provider === "mistral") {
    const count = Math.max(1, getMistralKeys().length);
    return NextResponse.json({ count, buckets: count });
  }

  const count = Math.max(1, getGroqKeys().length);
  return NextResponse.json({ count, buckets: count * 3 });
}
