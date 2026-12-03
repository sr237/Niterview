# Niterview

Niterview takes a GitHub profile URL, starts a voice interview, and shows a transcript and an AI score. The browser app is in `frontend/`; the API is in `backend/`.

## 1. Setup, environment, and commands

Use Bun 1.3.14. From the project root, install dependencies and copy `backend/.env.example` to `backend/.env`. Fill in the values before starting the backend.

```powershell
bun install
Copy-Item backend/.env.example backend/.env
```

Run these in separate terminals:

```powershell
bun run frontend
bun run backend
```

The frontend is served by Vite, usually at `http://localhost:5173`. The backend listens on `http://localhost:3001`. `frontend/src/lib/config.ts` hardcodes that backend URL.

Useful root commands are `bun run check-types`, `bun run build`, `bun run db:generate`, and `bun run db:migrate`. The migration command needs a reachable PostgreSQL database. Database migrations have **not been tested** here.

Environment variables read by the backend:

| Variable | Used by | Purpose |
|---|---|---|
| `DATABASE_URL` | `backend/prisma.config.ts`, `backend/prisma/schema.prisma` | PostgreSQL connection string. |
| `OPENAI_API_KEY` | `backend/routes.ts` and `backend/sideband.ts` | Authenticates requests and the sideband WebSocket to OpenAI. |
| `GEMINI_API_KEY` | `backend/result.ts` | Authenticates interview scoring requests to Google Gemini. |

The Deepgram token is currently written directly in `frontend/src/lib/useInterviewConnection.ts`; it is not an environment variable.

## 2. Folder structure

Each line describes one tracked source or configuration file.

```text
.gitignore — excludes dependencies, generated clients, build output, and local env files.
bun.lock — locks dependencies for Bun.
package.json — root run, build, type-check, and database scripts.
README.md — this guide.
frontend/package.json — frontend dependencies and Vite scripts.
frontend/tsconfig.json — frontend TypeScript settings and the @/ alias.
frontend/vite.config.ts — Vite root, Tailwind plugin, and @/ alias.
frontend/src/index.html — browser page and React entry script.
frontend/src/frontend.tsx — mounts the React app.
frontend/src/App.tsx — routes to the three screens and shows toast messages.
frontend/src/components/Form.tsx — GitHub form and interview creation request.
frontend/src/components/Interview.tsx — live interview screen and speaker display.
frontend/src/components/Result.tsx — result, feedback, and transcript screen.
frontend/src/components/ui/button.tsx — shared button and its variants.
frontend/src/components/ui/card.tsx — shared card pieces.
frontend/src/components/ui/input.tsx — shared text input.
frontend/src/components/ui/label.tsx — shared form label.
frontend/src/lib/config.ts — hardcoded backend URL.
frontend/src/lib/useInterviewConnection.ts — microphone, WebRTC, Deepgram, and transcript polling hook.
frontend/src/lib/utils.ts — class name helper `cn`.
frontend/styles/globals.css — Tailwind import, theme values, and base styles.
backend/.env.example — names and examples for the three backend environment variables.
backend/package.json — backend dependencies and Bun, Prisma, build, and type-check scripts.
backend/tsconfig.json — backend TypeScript settings.
backend/index.ts — loads local environment variables and starts Express.
backend/routes.ts — HTTP routes for interviews, sessions, user messages, and results.
backend/types.ts — Zod schema for the interview-start request.
backend/github.ts — fetches and maps GitHub repositories.
backend/sideband.ts — opens the OpenAI WebSocket and stores assistant transcript text.
backend/result.ts — Gemini scoring prompt, request, and response validation.
backend/db.ts — Prisma client instance.
backend/prisma.config.ts — Prisma schema, migrations, and database URL configuration.
backend/prisma/schema.prisma — database models and enums.
backend/prisma/migrations/migration_lock.toml — Prisma migration provider lock.
backend/prisma/migrations/20260801090749_mercor/migration.sql — creates Interview and Message tables and enums.
backend/prisma/migrations/20261203000000_add_feedback/migration.sql — adds Interview.feedback.
```

## 3. Full flow

`Form.onSubmit` sends the profile URL. `router` in `backend/routes.ts` gets GitHub repositories and creates an interview. `useInterviewConnection` sets up audio, WebRTC, Deepgram, and transcript polling. `initSideband` handles OpenAI WebSocket events. `calculateResult` sends a transcript to Gemini when the result route is requested and the interview is not marked Done.

```mermaid
sequenceDiagram
    participant Browser
    participant Backend
    participant GitHub
    participant Database
    participant OpenAI
    participant Deepgram
    participant Gemini as Scoring model

    Browser->>Backend: POST /api/v1/pre-interview with GitHub URL
    Backend->>GitHub: GET /users/{username}/repos
    GitHub-->>Backend: Repository objects
    Backend->>Database: Create Interview with GitHub metadata and Pre status
    Backend-->>Browser: Interview ID

    Browser->>Backend: POST /api/v1/session/{id} with SDP offer
    Backend->>OpenAI: POST /v1/realtime/calls with SDP and session config
    OpenAI-->>Backend: SDP answer and Location header with call ID
    Backend-->>Browser: SDP answer
    Backend->>OpenAI: Open sideband WebSocket
    Note over Backend,OpenAI: The code passes call ID to initSideband, but sideband.ts does not use it. The socket URL has a model parameter, not call_id, so this socket is not linked to the browser's call.

    Browser->>OpenAI: Microphone audio over WebRTC
    OpenAI-->>Browser: Interview audio over WebRTC
    Browser->>Deepgram: Audio chunks over WebSocket
    Deepgram-->>Browser: Transcript text events
    Browser->>Backend: POST user transcript text
    Backend->>Database: Save User message
    OpenAI-->>Backend: response.done on the sideband socket
    Backend->>Database: Save output_audio transcript as Assistant message

    Browser->>Backend: GET /api/v1/result/{id} repeatedly
    Backend->>Database: Read interview and messages
    Backend->>Gemini: Prompt plus serialized messages when status is not Done
    Gemini-->>Backend: JSON feedback and score
    Backend->>Database: Save feedback, score, and Done status
    Backend-->>Browser: Result response
```

The call ID connection shown as intended in the diagram is **not built yet**: the value is passed into `initSideband(callId, interviewId)`, but that function never uses `callId`. OpenAI's server-side controls guide documents `call_id` in the WebSocket URL for attaching to an existing WebRTC call: [OpenAI server-side controls](https://developers.openai.com/api/docs/guides/voice-server-controls).

## 4. GitHub data: fetch, conversion, storage, and read

`backend/github.ts` function `scrapeGitHub(username)` requests `https://api.github.com/users/${username}/repos`. For every returned repository it keeps exactly these values:

| GitHub API field | Stored object field | Conversion |
|---|---|---|
| `description` | `description` | copied as-is |
| `name` | `name` | copied as-is |
| `full_name` | `fullName` | renamed |
| `stargazers_count` | `starCount` | renamed |

`router`'s `POST /api/v1/pre-interview` stores `JSON.stringify(githubData)` in `Interview.githubMetadata`, whose Prisma type is `Json`. `initSideband` reads `interview.githubMetadata` and inserts it into the session instructions. It does not parse the stored string back into an object.

Fake example:

```json
[
  {
    "description": "A sample project",
    "name": "demo-app",
    "fullName": "alex/demo-app",
    "starCount": 12
  }
]
```

The code does not send a GitHub token, set pagination parameters, or request repository files, languages, or commit history. **Code:** `backend/github.ts:scrapeGitHub`, `backend/routes.ts` route `POST /api/v1/pre-interview`, `backend/sideband.ts:initSideband`.

## 5. WebRTC and audio

An SDP offer is the browser's description of its proposed peer connection, including media details. `useInterviewConnection` creates a `RTCPeerConnection`, adds the microphone audio track, creates an offer, and posts the SDP text to the backend. `router` in `backend/routes.ts` sends that offer and a session configuration to OpenAI. OpenAI returns an SDP answer; the backend returns its text, and the browser applies it with `setRemoteDescription`.

After negotiation, the browser and OpenAI send interview audio directly over the WebRTC peer connection. The backend carries the offer and answer during setup; it does not relay the live audio. The browser also records microphone chunks and sends those to Deepgram for transcription.

**Code:** `frontend/src/lib/useInterviewConnection.ts:useInterviewConnection`, `backend/routes.ts` route `POST /api/v1/session/:interviewId`.

## 6. Sideband

The backend opens a second WebSocket so it can send `session.update` instructions and inspect server events. It sends one `session.update` event with English-interview instructions and the stored GitHub metadata. On incoming messages it only acts on `response.done`; other events are ignored by application logic.

`routes.ts` reads a call ID from OpenAI's `Location` response header and passes it to `initSideband`. `sideband.ts` currently ignores that argument and connects to `wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1`. As a result, the sideband is not attached to the browser's WebRTC call, and its instructions/GitHub data are not applied to that browser call. **That link is not built yet.**

**Code:** `backend/routes.ts` route `POST /api/v1/session/:interviewId`, `backend/sideband.ts:initSideband`.

## 7. Transcript capture and storage

For the user's speech, `useInterviewConnection` records microphone audio as `audio/webm`, sends chunks to Deepgram, reads `channel.alternatives[0].transcript`, and posts each non-empty text event to `POST /api/v1/session/user/response/:interviewId`. `router` saves each posted string as a `Message` with `type: User`.

For the assistant, `initSideband` listens for `response.done`, looks for response content with `type: output_audio`, reads its `transcript`, and saves the joined text as a `Message` with `type: Assistant`. It does not save other assistant content types.

Both are read from the `Message` table by `GET /api/v1/result/:interviewId`. The interview screen polls every 3 seconds. The result screen also polls while waiting for Done.

**Code:** `frontend/src/lib/useInterviewConnection.ts:useInterviewConnection`, `backend/routes.ts`, `backend/sideband.ts:initSideband`, `frontend/src/components/Result.tsx:Result`.

## 8. Scoring and saved results

`calculateResult(messages)` in `backend/result.ts` sends the following prompt, with `{{USER_TRANSCRIPT}}` replaced by `JSON.stringify(messages)`:

```text

    You are an expert evaluator. Your job is to evaluate the users interview. Give them a score out of 10
    and also let them know any feedback you have about thier interview.

    Please return only a json which looks like this - 
    {
        feedback: string,
        score: number
    }

    DO NOT RETURN ANY OTHER TEXT
    {{USER_TRANSCRIPT}}
```

The serialized data contains each message's `type`, `message`, and `createdAt`. The request uses model `gemini-3.5-flash` and requests JSON MIME output. The code expects an object with a string `feedback` and integer `score`; Zod validates those fields. The score is requested out of 10. The code does not enforce a minimum or maximum score.

The `GET /api/v1/result/:interviewId` route starts scoring whenever the interview is not Done, sends the current result first, then saves `feedback`, `score`, and `status: Done` to the `Interview` row. The frontend polls this route during the live interview too, so scoring can begin before the user ends the interview. There is no lock to prevent overlapping scoring requests.

**Code:** `backend/result.ts:calculateResult`, `backend/routes.ts` route `GET /api/v1/result/:interviewId`, `frontend/src/lib/useInterviewConnection.ts:useInterviewConnection`, `frontend/src/components/Result.tsx:Result`.

## 9. Data sent to outside companies

| Company | Data sent by this code | Code location |
|---|---|---|
| GitHub | The username extracted from the submitted profile URL; the backend requests that user's repositories. | `backend/github.ts:scrapeGitHub` |
| OpenAI | The browser's SDP offer, a session config with model `gpt-realtime` and voice `marin`, a fixed safety identifier, and a sideband `session.update` containing interview instructions and stored GitHub metadata. The browser's microphone audio also goes directly to OpenAI over WebRTC. | `backend/routes.ts`, `backend/sideband.ts`, `frontend/src/lib/useInterviewConnection.ts` |
| Deepgram | Microphone audio chunks recorded as `audio/webm`, sent from the browser using a token embedded in frontend code. | `frontend/src/lib/useInterviewConnection.ts` |
| Google Gemini | Serialized transcript messages (`type`, `message`, `createdAt`) and the scoring prompt. | `backend/result.ts:calculateResult` |
| PostgreSQL host | GitHub metadata, interview status, user/assistant message text, timestamps, score, and feedback. | `backend/db.ts`, `backend/prisma/schema.prisma` |

## 10. Known limitations and test status

- The sideband WebSocket does not use the extracted call ID, so it is not linked to the browser's WebRTC call. The browser call therefore does not receive the GitHub-based `session.update` from this socket. **Not built yet.**
- `GET /api/v1/result/:interviewId` can score during the live interview because the interview screen polls it. Concurrent requests can start duplicate scoring.
- The score is out of 10, while `Result.tsx` displays `/100`.
- Deepgram's token is embedded in browser code. The backend URL is fixed to localhost, so deployment configuration is **not built yet**.
- Deepgram transcript events are saved whenever they contain text; the code does not check whether a transcript is final, so repeated or partial text may be stored.
- The interview screen has no visible recovery UI for microphone permission, WebRTC, or Deepgram connection failures.
- Authentication, user accounts, authorization, and interview history are **not built yet**.
- Type checks and production builds pass with the commands above. Real GitHub, OpenAI, Deepgram, Gemini, and PostgreSQL flows have **not been tested** in this workspace.

## Local file map

```text
.
├── backend/
│   ├── .env.example
│   ├── db.ts
│   ├── github.ts
│   ├── index.ts
│   ├── package.json
│   ├── result.ts
│   ├── routes.ts
│   ├── sideband.ts
│   ├── types.ts
│   ├── tsconfig.json
│   └── prisma/
│       ├── schema.prisma
│       ├── migrations/migration_lock.toml
│       ├── migrations/20260801090749_mercor/migration.sql
│       └── migrations/20261203000000_add_feedback/migration.sql
└── frontend/
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    ├── styles/globals.css
    └── src/
        ├── index.html
        ├── frontend.tsx
        ├── App.tsx
        ├── components/Form.tsx
        ├── components/Interview.tsx
        ├── components/Result.tsx
        ├── components/ui/button.tsx
        ├── components/ui/card.tsx
        ├── components/ui/input.tsx
        ├── components/ui/label.tsx
        ├── lib/config.ts
        ├── lib/utils.ts
        └── lib/useInterviewConnection.ts
```