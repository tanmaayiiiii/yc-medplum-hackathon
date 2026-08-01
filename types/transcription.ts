export type TranscriptUtterance = {
  speaker: number;
  start: number;
  end: number;
  transcript: string;
  confidence?: number;
};

export type VisitTranscriptionResult = {
  transcript: string;
  utterances: TranscriptUtterance[];
  duration?: number;
  requestId?: string;
};

export type VisitTranscriptionError = {
  error: string;
};
