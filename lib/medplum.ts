import { MedplumClient } from "@medplum/core";

let medplumClientPromise: Promise<MedplumClient> | null = null;

const getRequiredEnv = (name: string): string | null => {
  return process.env[name]?.trim() || null;
};

export const getMedplumBaseUrl = (): string => {
  return getRequiredEnv("MEDPLUM_BASE_URL") ?? "https://api.medplum.com/";
};

export const getMedplumClient = (): Promise<MedplumClient> => {
  if (!medplumClientPromise) {
    medplumClientPromise = (async () => {
      const clientId = getRequiredEnv("MEDPLUM_CLIENT_ID");
      const clientSecret = getRequiredEnv("MEDPLUM_CLIENT_SECRET");

      if (!clientId || !clientSecret) {
        throw new Error(
          "Server configuration is missing MEDPLUM_CLIENT_ID or MEDPLUM_CLIENT_SECRET.",
        );
      }

      const medplum = new MedplumClient({
        baseUrl: getMedplumBaseUrl(),
      });

      await medplum.startClientLogin(clientId, clientSecret);
      return medplum;
    })();
  }

  return medplumClientPromise;
};

