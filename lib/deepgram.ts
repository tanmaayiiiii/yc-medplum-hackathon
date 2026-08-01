import { parseDeepgramResponse } from "./transcription";
import { validateUploadFile } from "./upload";
import type { VisitTranscriptionResult } from "../types/transcription";

const DEEPGRAM_ENDPOINT = "https://api.deepgram.com/v1/listen";
const DEEPGRAM_TIMEOUT_MS = 120_000;

export class DeepgramRequestError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "DeepgramRequestError";
    this.status = status;
  }
}

const extractErrorMessage = async (response: Response): Promise<string> => {
  const contentType = response.headers.get("content-type") ?? "";

  if (contentType.includes("application/json")) {
    try {
      const payload = (await response.json()) as {
        err_code?: string;
        err_msg?: string;
        error?: string;
        message?: string;
      };
      return (
        payload.err_msg ??
        payload.error ??
        payload.message ??
        "Deepgram rejected the transcription request."
      );
    } catch {
      return "Deepgram rejected the transcription request.";
    }
  }

  const text = await response.text().catch(() => "");
  return text.trim() || "Deepgram rejected the transcription request.";
};

export const transcribeWithDeepgram = async (
  file: File,
  apiKey: string,
): Promise<VisitTranscriptionResult> => {
  const validationError = validateUploadFile(file);
  if (validationError) {
    throw new DeepgramRequestError(validationError, 400);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DEEPGRAM_TIMEOUT_MS);

  try {
    const arrayBuffer = await file.arrayBuffer();
    const body = Buffer.from(arrayBuffer);
    const url = new URL(DEEPGRAM_ENDPOINT);

    url.searchParams.set("model", "nova-3");
    url.searchParams.set("smart_format", "true");
    url.searchParams.set("punctuate", "true");
    url.searchParams.set("utterances", "true");
    url.searchParams.set("diarize_model", "latest");

    const response = await fetch(url.toString(), {
      method: "POST",
      headers: {
        Authorization: `Token ${apiKey}`,
        "Content-Type": file.type || "application/octet-stream",
        Accept: "application/json",
      },
      body,
      signal: controller.signal,
    });

    if (!response.ok) {
      const message = await extractErrorMessage(response);

      if (response.status === 401 || response.status === 403) {
        throw new DeepgramRequestError(
          "The Deepgram API key is invalid or does not have access.",
          response.status,
        );
      }

      if (response.status === 429) {
        throw new DeepgramRequestError(
          "Deepgram rate limited the request. Please wait a moment and try again.",
          response.status,
        );
      }

      if (response.status === 408 || response.status === 504) {
        throw new DeepgramRequestError(
          "The transcription request timed out. Please try again.",
          response.status,
        );
      }

      throw new DeepgramRequestError(message, response.status || 502);
    }

    const payload = (await response.json()) as Parameters<
      typeof parseDeepgramResponse
    >[0];
    return parseDeepgramResponse(payload);
  } catch (error) {
    if (error instanceof DeepgramRequestError) {
      throw error;
    }

    if (error instanceof DOMException && error.name === "AbortError") {
      throw new DeepgramRequestError(
        "The transcription request timed out. Please try again.",
        504,
      );
    }

    throw new DeepgramRequestError(
      "We could not transcribe this recording. Confirm that it contains audible speech and try again.",
      502,
    );
  } finally {
    clearTimeout(timeout);
  }
};

export const getDeepgramApiKey = (): string | null => {
  return process.env.DEEPGRAM_API_KEY?.trim() || null;
};
