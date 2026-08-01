import { NextResponse } from "next/server";
import {
  DeepgramRequestError,
  getDeepgramApiKey,
  transcribeWithDeepgram,
} from "../../../lib/deepgram";
import { hasMedplumConfiguration, saveTranscriptToSearch } from "../../../lib/medplum-store";

export const runtime = "nodejs";

const respondWithError = (message: string, status: number) => {
  return NextResponse.json({ error: message }, { status });
};

export async function POST(request: Request) {
  const apiKey = getDeepgramApiKey();

  if (!apiKey) {
    return respondWithError(
      "Server configuration is missing DEEPGRAM_API_KEY.",
      500,
    );
  }

  const formData = await request.formData().catch(() => null);
  const audio = formData?.get("audio");

  if (!(audio instanceof File)) {
    return respondWithError("Please upload an audio or video file.", 400);
  }

  try {
    const result = await transcribeWithDeepgram(audio, apiKey);
    if (hasMedplumConfiguration()) {
      try {
        const saved = await saveTranscriptToSearch(result, audio.name || null);
        return NextResponse.json({
          ...result,
          ...saved,
        });
      } catch {
        return NextResponse.json({
          ...result,
          medplum: {
            saved: false,
          },
          moss: {
            saved: false,
          },
        });
      }
    }

    return NextResponse.json({
      ...result,
      medplum: {
        saved: false,
      },
      moss: {
        saved: false,
      },
    });
  } catch (error) {
    if (error instanceof DeepgramRequestError) {
      return respondWithError(error.message, error.status);
    }

    return respondWithError(
      "We could not transcribe this recording. Confirm that it contains audible speech and try again.",
      502,
    );
  }
}
