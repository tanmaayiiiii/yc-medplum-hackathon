import { MossClient } from "@moss-dev/moss";

const getRequiredEnv = (name: string): string | null => {
  return process.env[name]?.trim() || null;
};

export const getMossProjectId = (): string | null => {
  return getRequiredEnv("MOSS_PROJECT_ID");
};

export const getMossProjectKey = (): string | null => {
  return getRequiredEnv("MOSS_PROJECT_KEY");
};

export const getMossBaseIndexName = (): string => {
  return getRequiredEnv("MOSS_INDEX_NAME") ?? "visit-knowledge";
};

export const getMossIndexName = (encounterId: string): string => {
  return `${getMossBaseIndexName()}-${encounterId}`;
};

export const hasMossConfiguration = (): boolean => {
  return Boolean(getMossProjectId() && getMossProjectKey());
};

export const createMossClient = (): MossClient => {
  const projectId = getMossProjectId();
  const projectKey = getMossProjectKey();

  if (!projectId || !projectKey) {
    throw new Error("Server configuration is missing MOSS_PROJECT_ID or MOSS_PROJECT_KEY.");
  }

  return new MossClient(projectId, projectKey);
};

