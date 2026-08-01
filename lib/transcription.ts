import type {
  TranscriptUtterance,
  VisitTranscriptionResult,
} from "../types/transcription";

type DeepgramWord = {
  speaker?: number;
};

type DeepgramUtterance = {
  speaker?: number;
  start?: number;
  end?: number;
  transcript?: string;
  confidence?: number;
  words?: DeepgramWord[];
};

type DeepgramAlternative = {
  transcript?: string;
  confidence?: number;
  utterances?: DeepgramUtterance[];
};

type DeepgramChannel = {
  alternatives?: DeepgramAlternative[];
};

type DeepgramResponse = {
  metadata?: {
    duration?: number;
    request_id?: string;
  };
  results?: {
    channels?: DeepgramChannel[];
  };
};

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const normalizeSpeaker = (value: unknown, fallback: number): number => {
  return isFiniteNumber(value) ? value : fallback;
};

const normalizeText = (value: unknown): string => {
  return typeof value === "string" ? value.trim() : "";
};

const formatSpeakerTranscript = (speaker: number, text: string): string => {
  return `Speaker ${speaker}: ${text}`;
};

export const parseDeepgramResponse = (
  payload: DeepgramResponse,
): VisitTranscriptionResult => {
  const channel = payload.results?.channels?.[0];
  const alternative = channel?.alternatives?.[0];
  const utterances = alternative?.utterances ?? [];
  const normalizedUtterances: Array<TranscriptUtterance | null> = utterances
    .map((utterance, index) => {
      const text = normalizeText(utterance.transcript);
      const speakerFromWords = utterance.words?.[0]?.speaker;
      const speaker = normalizeSpeaker(utterance.speaker ?? speakerFromWords, index + 1);

      if (!text) {
        return null;
      }

      return {
        speaker,
        start: isFiniteNumber(utterance.start) ? utterance.start : 0,
        end: isFiniteNumber(utterance.end) ? utterance.end : 0,
        transcript: text,
        confidence: isFiniteNumber(utterance.confidence)
          ? utterance.confidence
          : undefined,
      };
    });

  const filteredUtterances = normalizedUtterances.filter(
    (utterance): utterance is TranscriptUtterance => utterance !== null,
  );

  if (filteredUtterances.length > 0) {
    return {
      transcript: filteredUtterances
        .map((utterance) =>
          formatSpeakerTranscript(utterance.speaker, utterance.transcript),
        )
        .join("\n\n"),
      utterances: filteredUtterances,
      duration: isFiniteNumber(payload.metadata?.duration)
        ? payload.metadata?.duration
        : undefined,
      requestId: normalizeText(payload.metadata?.request_id) || undefined,
    };
  }

  const fallbackTranscript = normalizeText(alternative?.transcript);
  if (!fallbackTranscript) {
    throw new Error("Deepgram returned an empty transcript.");
  }

  return {
    transcript: fallbackTranscript,
    utterances: [],
    duration: isFiniteNumber(payload.metadata?.duration)
      ? payload.metadata?.duration
      : undefined,
    requestId: normalizeText(payload.metadata?.request_id) || undefined,
  };
};
