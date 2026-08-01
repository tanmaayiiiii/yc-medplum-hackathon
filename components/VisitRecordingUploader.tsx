"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import type {
  TranscriptUtterance,
  VisitTranscriptionResult,
} from "../types/transcription";
import { MAX_UPLOAD_BYTES, validateUploadFile } from "../lib/upload";

const ACCEPTED_TYPES = [
  ".mp3",
  ".wav",
  ".m4a",
  ".mp4",
  ".webm",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/mp4",
  "audio/x-m4a",
  "audio/m4a",
  "video/mp4",
  "audio/webm",
  "video/webm",
].join(",");

type SpeakerLabel = "Speaker" | "Doctor" | "Patient" | "Other";

type SpeakerLabels = Record<number, SpeakerLabel>;

type VisitTranscribeApiResponse = VisitTranscriptionResult & {
  medplum?: {
    saved: boolean;
    patientId?: string;
    encounterId?: string;
    documentReferenceId?: string;
    binaryId?: string;
  };
  moss?: {
    saved: boolean;
    indexName?: string;
    docCount?: number;
  };
};

type VisitKnowledgeMatch = {
  id: string;
  text: string;
  score: number;
  metadata?: Record<string, string>;
  payload?: string;
};

type VisitKnowledgeSearchResult = {
  query: string;
  indexName: string;
  docs: VisitKnowledgeMatch[];
};

const SPEAKER_LABEL_OPTIONS: Array<{ label: string; value: SpeakerLabel }> = [
  { label: "Speaker", value: "Speaker" },
  { label: "Doctor", value: "Doctor" },
  { label: "Patient", value: "Patient" },
  { label: "Other", value: "Other" },
];

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  const units = ["KB", "MB", "GB"] as const;
  let value = bytes / 1024;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`;
};

const formatTimestamp = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "00:00";
  }

  const totalSeconds = Math.floor(seconds);
  const minutes = Math.floor(totalSeconds / 60);
  const remainingSeconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
};

const formatDuration = (seconds?: number): string => {
  if (!Number.isFinite(seconds ?? Number.NaN)) {
    return "Unknown";
  }

  const totalSeconds = Math.max(0, Math.floor(seconds ?? 0));
  const minutes = Math.floor(totalSeconds / 60);
  const remainingSeconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
};

const buildTranscriptText = (
  result: VisitTranscriptionResult,
  file: File | null,
  speakerLabels: SpeakerLabels,
): string => {
  const lines: string[] = ["Visit Transcript"];

  if (file) {
    lines.push(`File: ${file.name}`);
  }

  if (Number.isFinite(result.duration ?? Number.NaN)) {
    lines.push(`Duration: ${formatDuration(result.duration)}`);
  }

  lines.push("");

  if (result.utterances.length > 0) {
    result.utterances.forEach((utterance) => {
      const label = speakerLabels[utterance.speaker] ?? "Speaker";
      const displayLabel =
        label === "Speaker" ? `Speaker ${utterance.speaker}` : label;

      lines.push(
        `[${formatTimestamp(utterance.start)}-${formatTimestamp(utterance.end)}] ${displayLabel}`,
      );
      lines.push(utterance.transcript);
      lines.push("");
    });
  } else {
    lines.push(result.transcript);
  }

  return lines.join("\n").trim() + "\n";
};

const getSpeakerIds = (utterances: TranscriptUtterance[]): number[] => {
  return Array.from(new Set(utterances.map((utterance) => utterance.speaker))).sort(
    (left, right) => left - right,
  );
};

export default function VisitRecordingUploader() {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [result, setResult] = useState<VisitTranscriptionResult | null>(null);
  const [speakerLabels, setSpeakerLabels] = useState<SpeakerLabels>({});
  const [isDragging, setIsDragging] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied">("idle");
  const [mossIndexName, setMossIndexName] = useState<string | null>(null);
  const [patientQuestion, setPatientQuestion] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResult, setSearchResult] =
    useState<VisitKnowledgeSearchResult | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaChunksRef = useRef<BlobPart[]>([]);
  const recordingTimerRef = useRef<number | null>(null);

  const speakerIds = useMemo(
    () => getSpeakerIds(result?.utterances ?? []),
    [result],
  );

  const clearOutput = () => {
    setResult(null);
    setSpeakerLabels({});
    setCopyState("idle");
    setMossIndexName(null);
    setPatientQuestion("");
    setSearchError(null);
    setSearchResult(null);
  };

  const stopRecordingResources = () => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }

    mediaRecorderRef.current = null;

    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
    mediaChunksRef.current = [];
    setIsRecording(false);
  };

  useEffect(() => {
    return () => {
      stopRecordingResources();
    };
  }, []);

  const handleFile = (selectedFile: File | null) => {
    setError(null);

    if (!selectedFile) {
      setFile(null);
      clearOutput();
      return;
    }

    const validationError = validateUploadFile(selectedFile);
    if (validationError) {
      setFile(null);
      clearOutput();
      setError(validationError);
      return;
    }

    setFile(selectedFile);
    clearOutput();
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    handleFile(event.dataTransfer.files?.[0] ?? null);
  };

  const transcribeFile = async (audioFile: File) => {
    setError(null);
    setIsTranscribing(true);

    try {
      const formData = new FormData();
      formData.append("audio", audioFile);

      const response = await fetch("/api/transcribe-visit", {
        method: "POST",
        body: formData,
      });

      const payload = (await response.json().catch(() => null)) as
        | VisitTranscribeApiResponse
        | { error?: string }
        | null;

      if (!response.ok) {
        const message =
          payload && "error" in payload && typeof payload.error === "string"
            ? payload.error
            : "We could not transcribe this recording. Confirm that it contains audible speech and try again.";
        throw new Error(message);
      }

      if (!payload || !("transcript" in payload)) {
        throw new Error(
          "We could not transcribe this recording. Confirm that it contains audible speech and try again.",
        );
      }

      setResult(payload);
      setMossIndexName(payload.moss?.indexName ?? null);
      const initialLabels: SpeakerLabels = {};
      getSpeakerIds(payload.utterances).forEach((speaker) => {
        initialLabels[speaker] = "Speaker";
      });
      setSpeakerLabels(initialLabels);
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleSubmit = async () => {
    if (!file || isTranscribing) {
      return;
    }

    try {
      await transcribeFile(file);
    } catch (submissionError) {
      setError(
        submissionError instanceof Error
          ? submissionError.message
          : "We could not transcribe this recording. Confirm that it contains audible speech and try again.",
      );
    } finally {
      setIsTranscribing(false);
    }
  };

  const transcriptText = useMemo(() => {
    if (!result) {
      return "";
    }

    return buildTranscriptText(result, file, speakerLabels);
  }, [file, result, speakerLabels]);

  const fileValidationError = file ? validateUploadFile(file) : "No file selected";

  const handleRecordToggle = async () => {
    if (isTranscribing) {
      return;
    }

    if (isRecording) {
      const recorder = mediaRecorderRef.current;
      if (!recorder || recorder.state === "inactive") {
        stopRecordingResources();
        return;
      }

      recorder.stop();
      return;
    }

    setError(null);
    clearOutput();

    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Recording is not supported in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMimeType =
        MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : MediaRecorder.isTypeSupported("audio/webm")
            ? "audio/webm"
            : "";

      const recorder = preferredMimeType
        ? new MediaRecorder(stream, { mimeType: preferredMimeType })
        : new MediaRecorder(stream);

      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      mediaChunksRef.current = [];
      setRecordingSeconds(0);

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          mediaChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        void (async () => {
          try {
            const blob = new Blob(mediaChunksRef.current, {
              type: recorder.mimeType || "audio/webm",
            });
            const extension = blob.type.includes("webm") ? "webm" : "wav";
            const recordedFile = new File(
              [blob],
              `visit-recording-${new Date().toISOString().replace(/[:.]/g, "-")}.${extension}`,
              { type: blob.type || "audio/webm" },
            );

            stopRecordingResources();
            mediaChunksRef.current = [];

            const validationError = validateUploadFile(recordedFile);
            if (validationError) {
              setError(validationError);
              return;
            }

            setFile(recordedFile);
            await transcribeFile(recordedFile);
          } catch (recordingStopError) {
            stopRecordingResources();
            setError(
              recordingStopError instanceof Error
                ? recordingStopError.message
                : "We could not process the recording.",
            );
          }
        })();
      };

      recorder.start();
      setIsRecording(true);

      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((seconds) => seconds + 1);
      }, 1000);
    } catch (recordingError) {
      stopRecordingResources();
      setError(
        recordingError instanceof Error
          ? recordingError.message
          : "We could not start microphone recording.",
      );
    }
  };

  const handleCopy = async () => {
    if (!transcriptText) {
      return;
    }

    await navigator.clipboard.writeText(transcriptText);
    setCopyState("copied");
    window.setTimeout(() => setCopyState("idle"), 1500);
  };

  const handleSearchPatientQuestion = async () => {
    if (!mossIndexName || !patientQuestion.trim() || isSearching) {
      return;
    }

    setSearchError(null);
    setSearchResult(null);
    setIsSearching(true);

    try {
      const response = await fetch("/api/search-visit-context", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          indexName: mossIndexName,
          query: patientQuestion.trim(),
          topK: 5,
        }),
      });

      const payload = (await response.json().catch(() => null)) as
        | VisitKnowledgeSearchResult
        | { error?: string }
        | null;

      if (!response.ok) {
        const message =
          payload && "error" in payload && typeof payload.error === "string"
            ? payload.error
            : "We could not search the visit context.";
        throw new Error(message);
      }

      if (!payload || !("docs" in payload)) {
        throw new Error("We could not search the visit context.");
      }

      setSearchResult(payload);
    } catch (searchSubmissionError) {
      setSearchError(
        searchSubmissionError instanceof Error
          ? searchSubmissionError.message
          : "We could not search the visit context.",
      );
    } finally {
      setIsSearching(false);
    }
  };

  const handleDownload = () => {
    if (!transcriptText) {
      return;
    }

    const blob = new Blob([transcriptText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${file?.name.replace(/\.[^/.]+$/, "") ?? "consultation"}-transcript.txt`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const processAnotherRecording = () => {
    setFile(null);
    setError(null);
    setResult(null);
    setSpeakerLabels({});
    setCopyState("idle");
  };

  return (
    <main className="shell">
      <section className="hero">
        <p className="eyebrow">Deepgram visit transcription</p>
        <h1>Process Visit Recording</h1>
        <p className="lede">
          Upload a recorded doctor-patient consultation to generate a
          speaker-separated transcript.
        </p>

        <div className="notice">
          This demo is intended for synthetic or consented recordings only and
          should not be used with real protected health information unless the
          proper security and compliance agreements are in place.
        </div>
      </section>

      <section className="panel">
        {!result ? (
          <>
            <div className="recording-actions">
              <button
                type="button"
                className={isRecording ? "secondary recording-live" : "primary"}
                onClick={handleRecordToggle}
                disabled={isTranscribing}
              >
                {isRecording ? "Stop & Transcribe Visit" : "Start Recording"}
              </button>
              <p className="recording-copy">
                {isRecording
                  ? `Recording now... ${formatDuration(recordingSeconds)} elapsed`
                  : "Press Start Recording to capture the visit from your microphone, then stop to transcribe it."}
              </p>
            </div>

            <div
              className={`dropzone ${isDragging ? "dropzone-active" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
            >
              <label className="dropzone-label" htmlFor="audio">
                <span className="dropzone-title">
                  Drop a recording here or choose a file
                </span>
                <span className="dropzone-copy">
                  Supports .mp3, .wav, .m4a, .mp4, and .webm up to 100 MB.
                </span>
              </label>
              <input
                id="audio"
                name="audio"
                type="file"
                accept={ACCEPTED_TYPES}
                onChange={(event) => handleFile(event.target.files?.[0] ?? null)}
              />
            </div>

            <div className="file-meta">
              <div>
                <span className="meta-label">Selected file</span>
                <span className="meta-value">{file?.name ?? "None selected"}</span>
              </div>
              <div>
                <span className="meta-label">File size</span>
                <span className="meta-value">
                  {file ? formatBytes(file.size) : "Unknown"}
                </span>
              </div>
            </div>

            {error ? <p className="error">{error}</p> : null}

            <button
              type="button"
              className="primary"
              onClick={handleSubmit}
              disabled={!file || isTranscribing || Boolean(fileValidationError)}
            >
              {isTranscribing ? "Transcribing and identifying speakers..." : "Transcribe Visit"}
            </button>
          </>
        ) : (
          <>
            <div className="result-head">
              <div>
                <span className="meta-label">Audio file</span>
                <span className="meta-value">{file?.name ?? "Unknown"}</span>
              </div>
              <div>
                <span className="meta-label">Recording duration</span>
                <span className="meta-value">
                  {Number.isFinite(result.duration ?? Number.NaN)
                    ? formatDuration(result.duration)
                    : "Unknown"}
                </span>
              </div>
              <div>
                <span className="meta-label">Detected speakers</span>
                <span className="meta-value">{speakerIds.length || 0}</span>
              </div>
            </div>

            <div className="speaker-mapping">
              <h2>Speaker mapping</h2>
              <p>
                Deepgram numbers speakers, but it does not know which person is
                the doctor or the patient. Label them here for display and
                download.
              </p>

              <div className="speaker-grid">
                {speakerIds.map((speaker) => (
                  <label key={speaker} className="speaker-card" htmlFor={`speaker-${speaker}`}>
                    <span className="meta-label">Speaker {speaker}</span>
                    <select
                      id={`speaker-${speaker}`}
                      value={speakerLabels[speaker] ?? "Speaker"}
                      onChange={(event) =>
                        setSpeakerLabels((current) => ({
                          ...current,
                          [speaker]: event.target.value as SpeakerLabel,
                        }))
                      }
                    >
                      {SPEAKER_LABEL_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>

            <div className="transcript">
              <div className="transcript-actions">
                <button type="button" className="secondary" onClick={handleCopy}>
                  {copyState === "copied" ? "Copied" : "Copy Transcript"}
                </button>
                <button type="button" className="secondary" onClick={handleDownload}>
                  Download .txt
                </button>
                <button type="button" className="primary" onClick={processAnotherRecording}>
                  Process Another Recording
                </button>
              </div>

              <div className="transcript-box">
                <pre>{transcriptText}</pre>
              </div>
            </div>

            <div className="moss-panel">
              <h2>Ask a patient question</h2>
              <p>
                Moss uses the saved visit snippets to pull back the most relevant
                transcript lines for a question like, "What follow-up did the
                doctor recommend?"
              </p>

              <div className="question-row">
                <input
                  className="question-input"
                  type="text"
                  value={patientQuestion}
                  onChange={(event) => setPatientQuestion(event.target.value)}
                  placeholder="Ask about this visit..."
                />
                <button
                  type="button"
                  className="primary"
                  onClick={handleSearchPatientQuestion}
                  disabled={!mossIndexName || !patientQuestion.trim() || isSearching}
                >
                  {isSearching ? "Searching..." : "Search with Moss"}
                </button>
              </div>

              {!mossIndexName ? (
                <p className="notice-inline">
                  Moss indexing was not available for this transcript, so this
                  question search is disabled.
                </p>
              ) : null}

              {searchError ? <p className="error">{searchError}</p> : null}

              {searchResult ? (
                <div className="moss-results">
                  <p className="moss-result-meta">
                    Found {searchResult.docs.length} match
                    {searchResult.docs.length === 1 ? "" : "es"} for{" "}
                    <strong>{searchResult.query}</strong>
                  </p>

                  <div className="moss-result-list">
                    {searchResult.docs.map((doc) => (
                      <article key={doc.id} className="moss-result-card">
                        <p className="moss-result-score">
                          Score {doc.score.toFixed(3)}
                        </p>
                        <p className="moss-result-text">{doc.text}</p>
                        {doc.metadata ? (
                          <p className="moss-result-meta">
                            {Object.entries(doc.metadata)
                              .map(([key, value]) => `${key}: ${value}`)
                              .join(" · ")}
                          </p>
                        ) : null}
                      </article>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </>
        )}
      </section>

      {result ? (
        <section className="utterances">
          <h2>Utterances</h2>
          <div className="utterance-list">
            {result.utterances.map((utterance, index) => {
              const label = speakerLabels[utterance.speaker] ?? "Speaker";
              const displayLabel =
                label === "Speaker" ? `Speaker ${utterance.speaker}` : label;

              return (
                <article
                  key={`${utterance.speaker}-${utterance.start}-${index}`}
                  className="utterance-card"
                >
                  <p className="utterance-meta">
                    [{formatTimestamp(utterance.start)}-{formatTimestamp(utterance.end)}]{" "}
                    {displayLabel}
                  </p>
                  <p className="utterance-text">{utterance.transcript}</p>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}
    </main>
  );
}
