import type { DocumentInfo } from "@moss-dev/moss";
import type { VisitTranscriptionResult } from "../types/transcription";
import { createMossClient, getMossIndexName, hasMossConfiguration } from "./moss";

type MossVisitContext = {
  patientId: string;
  encounterId: string;
  documentReferenceId: string;
  sourceFileName: string | null;
};

export type IndexedMossDocument = DocumentInfo;

const buildUtteranceDocs = (
  result: VisitTranscriptionResult,
  context: MossVisitContext,
): DocumentInfo[] => {
  return result.utterances.map((utterance, index) => ({
    id: `${context.documentReferenceId}-utterance-${index + 1}`,
    text: `Speaker ${utterance.speaker}: ${utterance.transcript}`,
    metadata: {
      kind: "utterance",
      patientId: context.patientId,
      encounterId: context.encounterId,
      documentReferenceId: context.documentReferenceId,
      speaker: String(utterance.speaker),
      start: String(utterance.start),
      end: String(utterance.end),
      sourceFileName: context.sourceFileName ?? "",
    },
    payload: JSON.stringify({
      kind: "utterance",
      speaker: utterance.speaker,
      start: utterance.start,
      end: utterance.end,
      transcript: utterance.transcript,
      confidence: utterance.confidence ?? null,
    }),
  }));
};

const buildSummaryDoc = (
  result: VisitTranscriptionResult,
  context: MossVisitContext,
): DocumentInfo => {
  const textParts = [
    `Visit transcript for encounter ${context.encounterId}.`,
    context.sourceFileName ? `Source file: ${context.sourceFileName}.` : null,
    result.duration ? `Duration: ${Math.round(result.duration)} seconds.` : null,
    result.transcript,
  ].filter((part): part is string => Boolean(part));

  return {
    id: `${context.documentReferenceId}-summary`,
    text: textParts.join("\n\n"),
    metadata: {
      kind: "summary",
      patientId: context.patientId,
      encounterId: context.encounterId,
      documentReferenceId: context.documentReferenceId,
      sourceFileName: context.sourceFileName ?? "",
    },
    payload: JSON.stringify({
      kind: "summary",
      transcript: result.transcript,
      duration: result.duration ?? null,
      requestId: result.requestId ?? null,
    }),
  };
};

export const buildMossDocuments = (
  result: VisitTranscriptionResult,
  context: MossVisitContext,
): DocumentInfo[] => {
  return [buildSummaryDoc(result, context), ...buildUtteranceDocs(result, context)];
};

export const saveTranscriptToMoss = async (
  result: VisitTranscriptionResult,
  context: MossVisitContext,
): Promise<{
  saved: boolean;
  indexName?: string;
  docCount?: number;
}> => {
  if (!hasMossConfiguration()) {
    return { saved: false };
  }

  const client = createMossClient();
  const indexName = getMossIndexName(context.encounterId);
  const docs = buildMossDocuments(result, context);

  try {
    try {
      await client.getIndex(indexName);
      await client.addDocs(indexName, docs, { upsert: true });
    } catch {
      await client.createIndex(indexName, docs);
    }

    return {
      saved: true,
      indexName,
      docCount: docs.length,
    };
  } finally {
    await client.close();
  }
};

export const searchMossVisitIndex = async (params: {
  indexName: string;
  query: string;
  topK?: number;
}): Promise<{
  query: string;
  indexName: string;
  docs: Array<{
    id: string;
    text: string;
    score: number;
    metadata?: Record<string, string>;
    payload?: string;
  }>;
}> => {
  if (!hasMossConfiguration()) {
    throw new Error("Server configuration is missing MOSS_PROJECT_ID or MOSS_PROJECT_KEY.");
  }

  const client = createMossClient();

  try {
    const result = await client.query(params.indexName, params.query, {
      topK: params.topK ?? 5,
    });

    return {
      query: result.query,
      indexName: result.indexName ?? params.indexName,
      docs: result.docs.map((doc) => ({
        id: doc.id,
        text: doc.text,
        score: doc.score,
        metadata: doc.metadata,
        payload: doc.payload,
      })),
    };
  } finally {
    await client.close();
  }
};

