# yc-medplum-hackathon

## Deepgram visit transcription

This app supports uploading a prerecorded visit recording, sending it to a secure server endpoint, and returning a speaker-separated transcript from Deepgram.

### Environment

Create a `.env.local` file with:

```bash
DEEPGRAM_API_KEY=your_key_here
MEDPLUM_BASE_URL=https://api.medplum.com/
MEDPLUM_CLIENT_ID=your_client_id_here
MEDPLUM_CLIENT_SECRET=your_client_secret_here
MEDPLUM_PATIENT_ID=optional_existing_patient_id
MEDPLUM_ENCOUNTER_ID=optional_existing_encounter_id
MOSS_PROJECT_ID=your_moss_project_id_here
MOSS_PROJECT_KEY=your_moss_project_key_here
MOSS_INDEX_NAME=visit-knowledge
```

### Install

```bash
npm install
```

### Run

```bash
npm run dev
```

Then open `http://localhost:3000`.

### Supported input

- `.mp3`
- `.wav`
- `.m4a`
- `.mp4`
- `.webm`

Files are validated in the browser and again on the server. The interface uses a 100 MB upload limit.

### How it works

1. Upload a prerecorded consultation.
2. Click `Transcribe Visit`.
3. The browser sends the file to `/api/transcribe-visit`.
4. The server calls Deepgram with `model=nova-3`, `smart_format=true`, `punctuate=true`, `utterances=true`, and `diarize_model=latest`.
5. The server also stores the transcript in Medplum as a `Binary` wrapped by a `DocumentReference`, linked to a demo `Patient` and `Encounter`.
6. The server also indexes transcript chunks in Moss so the app can retrieve the most relevant snippets for a patient question.
7. The app shows the transcript, lets you copy it, and lets you download it as a `.txt` file.

### Notes

- Recordings are processed in memory and are not intentionally persisted.
- Speaker labels start as numbered speakers and can be manually mapped to Doctor, Patient, or Other.
- The Deepgram API key stays on the server and never reaches browser code.
- The Medplum client secret stays on the server and never reaches browser code.
- If Medplum credentials are missing, transcription still works, but the transcript is not saved to Medplum.
- If `MEDPLUM_PATIENT_ID` or `MEDPLUM_ENCOUNTER_ID` are set, the transcript is linked to those existing resources instead of demo records.
- If Moss credentials are missing, transcription still works, but the transcript is not indexed in Moss.
