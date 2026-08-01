export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

const SUPPORTED_MIME_TYPES = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/x-pn-wav",
  "audio/mp4",
  "audio/x-m4a",
  "audio/m4a",
  "video/mp4",
  "audio/webm",
  "video/webm",
]);

const SUPPORTED_EXTENSIONS = new Set(["mp3", "wav", "m4a", "mp4", "webm"]);

const hasSupportedExtension = (filename: string): boolean => {
  const extension = filename.split(".").pop()?.toLowerCase() ?? "";
  return SUPPORTED_EXTENSIONS.has(extension);
};

export const validateUploadFile = (file: File): string | null => {
  if (file.size <= 0) {
    return "The selected file is empty.";
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return "The selected file is too large. Please choose a file under 100 MB.";
  }

  const mimeType = file.type.toLowerCase();
  if (mimeType && SUPPORTED_MIME_TYPES.has(mimeType)) {
    return null;
  }

  if (hasSupportedExtension(file.name)) {
    return null;
  }

  return "Unsupported file type. Please upload an .mp3, .wav, .m4a, .mp4, or .webm file.";
};
