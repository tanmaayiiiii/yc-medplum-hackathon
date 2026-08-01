import { NextResponse } from "next/server";
import { searchMossVisitIndex } from "../../../lib/moss-store";

export const runtime = "nodejs";

const respondWithError = (message: string, status: number) => {
  return NextResponse.json({ error: message }, { status });
};

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as
    | { indexName?: string; query?: string; topK?: number }
    | null;

  const indexName = body?.indexName?.trim();
  const query = body?.query?.trim();

  if (!indexName) {
    return respondWithError("Please provide a Moss index name.", 400);
  }

  if (!query) {
    return respondWithError("Please enter a question to search.", 400);
  }

  try {
    const result = await searchMossVisitIndex({
      indexName,
      query,
      topK: body?.topK,
    });

    return NextResponse.json(result);
  } catch (error) {
    return respondWithError(
      error instanceof Error ? error.message : "We could not search the visit context.",
      502,
    );
  }
}
