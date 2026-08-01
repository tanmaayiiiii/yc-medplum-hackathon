import type { Binary, DocumentReference, Encounter, Patient } from "@medplum/fhirtypes";
import type { VisitTranscriptionResult } from "../types/transcription";
import { getMedplumClient } from "./medplum";
import { saveTranscriptToMoss } from "./moss-store";

const DEMO_IDENTIFIER_SYSTEM = "urn:medplum:yc-medplum-hackathon";
const DEMO_PATIENT_IDENTIFIER = "demo-patient";
const DEMO_ENCOUNTER_IDENTIFIER = "demo-encounter";

type VisitContext = {
  patient: Patient;
  encounter: Encounter;
};

const encodeBase64 = (value: string): string => {
  return Buffer.from(value, "utf8").toString("base64");
};

const buildTranscriptPayload = (
  result: VisitTranscriptionResult,
  sourceFileName: string | null,
) => {
  return {
    sourceFileName,
    savedAt: new Date().toISOString(),
    transcript: result.transcript,
    utterances: result.utterances,
    duration: result.duration ?? null,
    requestId: result.requestId ?? null,
  };
};

const getConfiguredPatientId = (): string | null => {
  return process.env.MEDPLUM_PATIENT_ID?.trim() || null;
};

const getConfiguredEncounterId = (): string | null => {
  return process.env.MEDPLUM_ENCOUNTER_ID?.trim() || null;
};

const getOrCreateDemoPatient = async () => {
  const medplum = await getMedplumClient();
  const configuredPatientId = getConfiguredPatientId();
  if (configuredPatientId) {
    return medplum.readResource("Patient", configuredPatientId);
  }

  const existing = await medplum.searchOne(
    "Patient",
    `identifier=${DEMO_IDENTIFIER_SYSTEM}|${DEMO_PATIENT_IDENTIFIER}`,
  );

  if (existing) {
    return existing;
  }

  const patient: Patient = {
    resourceType: "Patient",
    active: true,
    identifier: [
      {
        system: DEMO_IDENTIFIER_SYSTEM,
        value: DEMO_PATIENT_IDENTIFIER,
      },
    ],
    name: [
      {
        use: "usual",
        family: "Demo",
        given: ["Visit"],
      },
    ],
  };

  return medplum.createResource(patient);
};

const getOrCreateDemoEncounter = async (patient: Patient) => {
  const medplum = await getMedplumClient();
  const configuredEncounterId = getConfiguredEncounterId();
  if (configuredEncounterId) {
    return medplum.readResource("Encounter", configuredEncounterId);
  }

  const existing = await medplum.searchOne(
    "Encounter",
    `identifier=${DEMO_IDENTIFIER_SYSTEM}|${DEMO_ENCOUNTER_IDENTIFIER}`,
  );

  if (existing) {
    return existing;
  }

  const now = new Date().toISOString();
  const encounter: Encounter = {
    resourceType: "Encounter",
    status: "finished",
    class: {
      system: "http://terminology.hl7.org/CodeSystem/v3-ActCode",
      code: "AMB",
      display: "ambulatory",
    },
    subject: {
      reference: `Patient/${patient.id}`,
    },
    period: {
      start: now,
      end: now,
    },
    identifier: [
      {
        system: DEMO_IDENTIFIER_SYSTEM,
        value: DEMO_ENCOUNTER_IDENTIFIER,
      },
    ],
  };

  return medplum.createResource(encounter);
};

const getVisitContext = async (): Promise<VisitContext> => {
  const patient = await getOrCreateDemoPatient();
  const encounter = await getOrCreateDemoEncounter(patient);
  return { patient, encounter };
};

export const saveTranscriptToMedplum = async (
  result: VisitTranscriptionResult,
  sourceFileName: string | null,
): Promise<{
  patientId: string;
  encounterId: string;
  documentReferenceId: string;
  binaryId: string;
}> => {
  const medplum = await getMedplumClient();
  const { patient, encounter } = await getVisitContext();
  const savedAt = new Date().toISOString();
  const payload = buildTranscriptPayload(result, sourceFileName);
  const binary: Binary = {
    resourceType: "Binary",
    contentType: "application/json",
    data: encodeBase64(JSON.stringify(payload, null, 2)),
    securityContext: {
      reference: `Patient/${patient.id}`,
    },
  };

  const savedBinary = await medplum.createResource(binary);

  const documentReference: DocumentReference = {
    resourceType: "DocumentReference",
    status: "current",
    docStatus: "final",
    subject: {
      reference: `Patient/${patient.id}`,
    },
    date: savedAt,
    description: "Deepgram visit transcript",
    content: [
      {
        attachment: {
          contentType: "application/json",
          title: sourceFileName
            ? `Visit transcript for ${sourceFileName}`
            : "Visit transcript",
          url: `Binary/${savedBinary.id}`,
          creation: savedAt,
          size: Buffer.byteLength(JSON.stringify(payload, null, 2), "utf8"),
        },
      },
    ],
    context: {
      encounter: [
        {
          reference: `Encounter/${encounter.id}`,
        },
      ],
      sourcePatientInfo: {
        reference: `Patient/${patient.id}`,
      },
      period: {
        start: savedAt,
        end: savedAt,
      },
    },
  };

  const savedDocument = await medplum.createResource(documentReference);

  return {
    patientId: String(patient.id ?? ""),
    encounterId: String(encounter.id ?? ""),
    documentReferenceId: String(savedDocument.id ?? ""),
    binaryId: String(savedBinary.id ?? ""),
  };
};

export const saveTranscriptToSearch = async (
  result: VisitTranscriptionResult,
  sourceFileName: string | null,
): Promise<{
  moss?: {
    saved: boolean;
    indexName?: string;
    docCount?: number;
  };
  medplum: {
    patientId: string;
    encounterId: string;
    documentReferenceId: string;
    binaryId: string;
  };
}> => {
  const medplum = await saveTranscriptToMedplum(result, sourceFileName);
  const moss = await saveTranscriptToMoss(result, {
    patientId: medplum.patientId,
    encounterId: medplum.encounterId,
    documentReferenceId: medplum.documentReferenceId,
    sourceFileName,
  });

  return { medplum, moss };
};

export const hasMedplumConfiguration = (): boolean => {
  return Boolean(
    process.env.MEDPLUM_CLIENT_ID?.trim() &&
      process.env.MEDPLUM_CLIENT_SECRET?.trim(),
  );
};
