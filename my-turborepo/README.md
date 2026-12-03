# Niterview

Niterview is a browser based voice interview practice app. A candidate can provide a GitHub profile, upload a plain text resume, or provide both. The frontend creates an interview, streams microphone audio to an OpenAI Realtime WebRTC call, sends a second copy to Deepgram for transcription, and displays a transcript. The backend stores interview messages in PostgreSQL and asks Gemini to produce a score and written feedback.

This guide follows the code in chronological order and calls out important gaps between the intended flow and what the current implementation actually does.

## Contents

1. [Architecture](#architecture)
2. [Run locally](#run-locally)
3. [Codebase map](#codebase-map)
4. [Chronological walkthrough](#chronological-walkthrough)
5. [Data model and external services](#data-model-and-external-services)
6. [Current behavior and limitations](#current-behavior-and-limitations)
7. [Technical interview questions and answers](#technical-interview-questions-and-answers)

## Architecture

```mermaid
sequenceDiagram
    actor Candidate
    participant UI as React / Vite
    participant API as Express / Bun
    participant GH as GitHub REST API
    participant DB as PostgreSQL / Prisma
    participant OA as OpenAI Realtime
    participant DG as Deepgram
    participant GM as Google Gemini

    Candidate->>UI: Open app and enter GitHub and/or select text resume
    UI->>API: POST /api/v1/pre-interview
    API->>GH: GET public repositories (if GitHub URL supplied)
    GH-->>API: Repository details
    API->>DB: Create Interview with GitHub metadata + resume text
    API-->>UI: { id }
    UI->>UI: Navigate to /interview/:interviewId
    UI->>UI: Request microphone and create RTCPeerConnection
    UI->>API: POST SDP offer to /api/v1/session/:interviewId
    API->>OA: POST /v1/realtime/calls
    OA-->>API: SDP answer and call Location
    API-->>UI: SDP answer
    UI->>OA: Send microphone audio and receive AI audio over WebRTC
    UI->>DG: Microphone chunks via WebSocket
    DG-->>UI: Transcript events
    UI->>API: POST user transcript text
    API->>DB: Save User Message
    OA-->>API: response.done on sideband socket (if attached)
    API->>DB: Save Assistant Message
    UI->>API: GET /api/v1/result/:id polling
    API->>DB: Read messages and interview status
    API->>GM: Evaluate serialized messages
    GM-->>API: JSON feedback and score
    API->>DB: Save feedback, score, Done status
    UI->>API: Poll result route
    API-->>UI: Score, feedback, transcript, status
```

The sequence shows the intended conceptual flow. The implementation has two important discrepancies: the sideband WebSocket currently does not attach to the call ID, and the result route triggers evaluation whenever it is requested for a not-Done interview. See [Current behavior and limitations](#current-behavior-and-limitations).

## Run locally

### Requirements

- Bun 1.3.14 (the version declared in the root `package.json`)
- PostgreSQL
- OpenAI API key with Realtime access
- Google Gemini API key
- A Deepgram API token (currently embedded in frontend source; see security notes below)

### Install and configure

From the repository root in PowerShell:

```powershell
bun install
Copy-Item backend/.env.example backend/.env
```

Set `DATABASE_URL`, `OPENAI_API_KEY`, and `GEMINI_API_KEY` in `backend/.env`. The database URL must point to a reachable PostgreSQL database. The frontend's backend address is currently fixed as `http://localhost:3001` in `frontend/src/lib/config.ts`.

Generate the Prisma client and apply migrations:

```powershell
bun run db:generate
bun run db:migrate
```

Run the frontend and backend in separate terminals:

```powershell
bun run backend
```

```powershell
bun run frontend
```

Vite normally serves the frontend at `http://localhost:5173`; Express listens on `http://localhost:3001`.

### Root scripts

| Command | Purpose |
|---|---|
| `bun run frontend` | Start Vite in development mode. |
| `bun run backend` | Start Bun with watch mode on `backend/index.ts`. |
| `bun run build` | Build the Vite frontend, then bundle the backend. |
| `bun run check-types` | Run TypeScript checks for frontend and backend. |
| `bun run db:generate` | Generate Prisma client. |
| `bun run db:migrate` | Apply development migrations to PostgreSQL. |
| `bun run format` | Format TypeScript, TSX, and Markdown files with Prettier. |

## Codebase map

```text
.
├── package.json                         # Bun workspaces and root scripts
├── bun.lock                              # Locked dependency versions
├── README.md
├── frontend/
│   ├── package.json                      # React, Vite, Tailwind, router dependencies
│   ├── vite.config.ts                    # Vite config and @ alias
│   ├── styles/globals.css                # Global Tailwind styles/theme
│   └── src/
│       ├── index.html                    # Browser document and root element
│       ├── frontend.tsx                  # React createRoot entry
│       ├── App.tsx                       # Browser routes and toast host
│       ├── components/
│       │   ├── Form.tsx                  # GitHub/resume intake and interview creation
│       │   ├── Interview.tsx             # Live call UI and end navigation
│       │   ├── Result.tsx                 # Result polling and rendered transcript/score
│       │   └── ui/                       # Shared Button, Card, Input, Label primitives
│       └── lib/
│           ├── config.ts                 # Backend base URL
│           ├── useInterviewConnection.ts  # Microphone, WebRTC, Deepgram, transcript polling
│           └── utils.ts                  # Tailwind class merge helper
└── backend/
    ├── .env.example                      # Required backend environment variables
    ├── index.ts                          # dotenv, Express middleware, server startup
    ├── routes.ts                         # HTTP API handlers
    ├── types.ts                          # Zod request validation
    ├── github.ts                         # Public GitHub repository lookup
    ├── sideband.ts                       # OpenAI Realtime WebSocket event handling
    ├── result.ts                         # Gemini evaluation prompt and schema
    ├── db.ts                             # Prisma client singleton
    └── prisma/
        ├── schema.prisma                 # Interview and Message models/enums
        └── migrations/                   # PostgreSQL schema history
```

## Chronological walkthrough

### 1. Browser opens the app

Vite serves `frontend/src/index.html`, which provides the `root` DOM element and loads `src/frontend.tsx`. `frontend.tsx` calls React's `createRoot` and renders `App`.

`App.tsx` installs `BrowserRouter`, declares three routes, and mounts Sonner's `Toaster`:

- `/` renders `Form`.
- `/interview/:interviewId` renders `Interview`.
- `/result/:interviewId` renders `Result`.

The shared UI files under `components/ui` wrap basic controls. Tailwind classes style the screens; `lib/utils.ts` combines `clsx` and `tailwind-merge` through `cn`.

### 2. Candidate supplies GitHub and/or a resume

`Form.tsx` keeps the GitHub URL and resume text in React state. GitHub is entered as a profile URL. The resume picker accepts `.txt`, `.md`, and `.text`; the selected file is read locally with `File.text()` and its text is kept in state. The browser rejects files larger than 1 MiB. At least one of GitHub URL or non-empty resume text is required.

On submit, the form posts JSON to `POST http://localhost:3001/api/v1/pre-interview`:

```json
{
  "github": "https://github.com/example",
  "resume": "Plain text resume content"
}
```

The user may provide either field or both. This upload is plain text only: the application does not parse PDF or Word documents. The resume text goes from the browser to the backend and is stored with interview context.

### 3. Backend validates the intake and gathers profile context

`backend/index.ts` loads `.env`, creates Express, enables JSON and SDP/text body parsing, enables CORS, attaches `router`, and listens on port 3001.

The pre-interview route in `backend/routes.ts` validates the request with `PreInterviewBody` from `types.ts`. The schema allows optional `github` and `resume`, caps resume text at 1,000,000 characters, and requires at least one non-empty source. When GitHub is provided, the route accepts a GitHub profile URL, extracts its username, and calls `scrapeGitHub` in `github.ts`.

`github.ts` requests `https://api.github.com/users/{username}/repos` and maps each public repository to `description`, `name`, `fullName`, and `starCount`. The route creates an `Interview` with status `Pre` and stores a JSON string containing `{ repositories, resume }` in `githubMetadata`. Prisma's column is JSONB, so it stores that string as a JSON scalar rather than as the original nested object.

The route returns `{ id }`. `Form` navigates to `/interview/{id}`.

### 4. Interview page initializes browser audio

`Interview.tsx` reads `interviewId` from the route and calls `useInterviewConnection(interviewId)`. It renders interviewer/candidate speaker cards, a connection status, a transcript, and an End Interview button. Clicking the button navigates to `/result/{id}`; it does not send an explicit “end” request to the backend.

Inside the hook, `connect()` creates an autoplay audio element and an `RTCPeerConnection`. `getUserMedia({ audio: true })` requests microphone permission. The same microphone `MediaStream` will be used for the live AI call and transcription.

### 5. Browser and OpenAI negotiate WebRTC

The hook opens a WebSocket to Deepgram. When that socket opens, a `MediaRecorder` starts on the microphone stream and emits `audio/webm` chunks every 250 milliseconds. Each chunk is sent to Deepgram if the socket remains open.

For the voice interview, the hook adds the microphone track to the peer connection, creates an SDP offer, sets it as the local description, and posts the SDP body to `POST /api/v1/session/:interviewId` with content type `application/sdp`.

The backend creates the OpenAI session payload (`gpt-realtime`, output voice `marin`) and posts the offer to OpenAI's Realtime calls endpoint. When OpenAI responds successfully with a `Location` header, the backend extracts the call ID, returns the SDP answer to the browser, and invokes `initSideband(callId, interviewId)`. The browser applies the answer with `setRemoteDescription`; WebRTC then carries live audio directly between browser and OpenAI. The backend is not relaying the ongoing audio.

The hook marks the UI connected after applying the remote description. `peer.ontrack` routes the AI audio stream to the autoplay element. Audio track mute/unmute events drive the AI speaking indicator.

### 6. Deepgram transcript and assistant transcript are persisted

Deepgram sends JSON events. The hook reads `channel.alternatives[0].transcript`. For any non-empty transcript string, it updates the user's speaking indicator and posts `{ message }` to `POST /api/v1/session/user/response/:interviewId`. The backend stores it as a `Message` with type `User`.

The backend sideband handler is intended to observe OpenAI events. On `response.done`, it finds content items with type `output_audio`, joins their `transcript` text, and saves the result as an `Assistant` message. Other event types and other content types are ignored.

Meanwhile, the hook polls `GET /api/v1/result/:interviewId` every three seconds and copies the returned transcript to React state. `Interview.tsx` displays assistant messages on the left and user messages on the right.

### 7. Candidate ends the call and opens results

Clicking End Interview only changes the route. React unmount cleanup in `useInterviewConnection` clears timers, stops the `MediaRecorder`, closes the Deepgram socket, stops microphone tracks, closes the peer connection, and detaches the audio element.

The `Result` component immediately requests `GET /api/v1/result/:interviewId`, then repeats every five seconds until the returned status is `Done`. It sorts transcript entries by `createdAt` before displaying them.

### 8. Backend evaluates and the page renders feedback

The result route loads the `Interview` and related `Message` rows via Prisma. It builds a response containing score, feedback, transcript, and status, sends that response, then—if the interview's stored status was not `Done`—calls `calculateResult` with the messages.

`result.ts` serializes those message records into a prompt for Gemini model `gemini-3.5-flash`. It asks for JSON containing a feedback string and integer score. Zod validates the parsed response, then the route stores feedback, score, and status `Done` in PostgreSQL.

Because the route responds before saving evaluation, the result screen can first receive the old status and show its analyzing state. A later five-second poll receives `Done` and displays the score, feedback, and transcript. The current evaluator prompt requests a score out of 10, while the result UI labels it `/100` and its color bands assume a 0–100 range; those units are inconsistent.

## Data model and external services

### PostgreSQL models

| Model / enum | Fields | Role |
|---|---|---|
| `Interview` | `id` UUID, `githubMetadata` JSONB, `status`, `score` (default 0), nullable `feedback`, `conversations` relation | Candidate context and computed result. |
| `Message` | `id` UUID, `message`, `type`, `interviewId`, `createdAt` | One saved user or assistant transcript entry. |
| `InterviewStatus` | `Pre`, `InProgress`, `Done` | Interview lifecycle enum. Current route creates `Pre`; the code does not transition it to `InProgress`. |
| `MessageType` | `User`, `Assistant` | Transcript speaker role. |

The first migration creates the enums and tables; the later migration adds nullable `Interview.feedback`. `db.ts` exports a Prisma client used by the routes and sideband handler.

### Network/data boundaries

| Service | Data this code sends or receives | Code path |
|---|---|---|
| GitHub | Username in a public repositories request; receives repository name, description, full name, and star count. | `github.ts`, pre-interview route |
| OpenAI | SDP offer and realtime config; browser microphone audio over WebRTC. Sideband is intended to carry instructions/context and receive assistant events. | session route, `useInterviewConnection.ts`, `sideband.ts` |
| Deepgram | Browser microphone audio chunks; returns transcript event text. | `useInterviewConnection.ts` |
| Google Gemini | Serialized transcript and scoring prompt; returns JSON feedback/score. | `result.ts` |
| PostgreSQL | GitHub metadata, resume text, message text, timestamps, status, score, feedback. | Prisma schema and routes |

The Deepgram token is currently hardcoded in frontend code. Frontend-delivered credentials are visible to users; replace it with a short-lived token minted by a backend endpoint before deploying. Resume content is sent to the backend and included in the interview context sent through the intended OpenAI sideband instructions.

## Current behavior and limitations

- **Sideband is not attached to the realtime call.** `routes.ts` extracts `callId` and passes it to `initSideband`, but `sideband.ts` does not use the parameter. It opens `wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1`; it therefore does not control or observe the browser call as written. Candidate context may not reach the actual interviewer, and assistant messages may not be persisted.
- **Result fetching triggers scoring.** The interview screen itself polls the result route every three seconds. That route starts Gemini evaluation for every interview not already `Done`, even before the candidate clicks End Interview. There is no explicit finalize endpoint or lock against overlapping evaluations.
- **Evaluation response is sent before status update.** The first request can return stale `Pre` status and trigger evaluation after the response; a later poll is needed to show the finished result.
- **Score scale mismatch.** Gemini is asked for a score out of 10; UI renders `/100` and uses percentage-like thresholds. Score range is not validated.
- **Resume format is text only.** The frontend reads `.txt`, `.md`, and `.text`, with a 1 MiB file limit. PDF/DOCX parsing and durable file storage are not implemented. Resume is stored inline in JSONB interview metadata.
- **Transcript quality.** The frontend does not check whether Deepgram results are final, so partial/repeated transcript events can be saved as separate user messages.
- **Status lifecycle is incomplete.** `InProgress` exists in the Prisma enum but is not written by current code.
- **Failure/recovery UX is limited.** The hook does not expose microphone permission, Deepgram, or WebRTC errors to the screen. The pre-interview route also has limited handling for upstream GitHub errors.
- **Configuration is local-development oriented.** Backend URL is hardcoded to localhost. There are no accounts, authentication, authorization, or interview ownership checks.
- **External integrations/database have not been validated by this README update.** A successful local typecheck/build would not prove live API credentials, PostgreSQL migrations, or provider behavior.

## Technical interview questions and answers

These questions are grounded in this repository's actual implementation and are useful for explaining its design and tradeoffs.

1. **How does the frontend start?**
   `frontend.tsx` finds `#root`, calls `createRoot`, and renders `App`; Vite serves the HTML entry.

2. **How is navigation implemented?**
   `App.tsx` uses React Router with `/`, `/interview/:interviewId`, and `/result/:interviewId` routes.

3. **What does the intake form send?**
   It POSTs JSON containing `github` and `resume` fields to `/api/v1/pre-interview`.

4. **Can a candidate start with only a resume?**
   Yes. The Zod schema requires at least one of non-empty GitHub URL or resume text.

5. **What resume formats are currently supported?**
   Plain text formats `.txt`, `.md`, and `.text`; PDF and DOCX extraction are not implemented.

6. **Where is the resume read?**
   In the browser, `File.text()` loads its contents into React state before submission.

7. **How large a resume can be uploaded?**
   The form limits files to 1 MiB and the API limits resume text to 1,000,000 characters.

8. **How is request validation handled?**
   `PreInterviewBody` in `backend/types.ts` validates optional strings, the resume size, and that at least one source is provided.

9. **How is a GitHub username derived?**
   The route matches a profile URL with a regular expression and captures the path segment after `github.com`.

10. **What GitHub information is collected?**
    Public repo description, name, full name, and stargazer count via the users' repositories endpoint.

11. **Does GitHub ingestion fetch source code?**
    No. It requests repository metadata only; no source files, commits, languages, or private repositories are retrieved.

12. **How is interview context persisted?**
    The route stores a JSON string containing repositories and resume in the `githubMetadata` JSONB column of `Interview`.

13. **What are the main database entities?**
    `Interview` stores context and result state; related `Message` rows store user/assistant transcript text with timestamps.

14. **How does the app obtain microphone audio?**
    `navigator.mediaDevices.getUserMedia({ audio: true })` asks for permission and returns a `MediaStream`.

15. **What is WebRTC doing here?**
    It establishes a low-latency browser-to-OpenAI audio connection; the backend exchanges SDP during setup but does not relay ongoing audio.

16. **What is SDP?**
    Session Description Protocol describes media/session capabilities. The browser posts its offer and applies the server-returned answer.

17. **How does the backend create the OpenAI call?**
    It posts the offer plus a realtime session form field to `/v1/realtime/calls` using the server-side OpenAI key.

18. **What is the sideband WebSocket intended to do?**
    Send session instructions/context and observe assistant events so the server can persist assistant transcript text.

19. **Is sideband currently connected to the browser's call?**
    No. Although the caller passes a call ID, `initSideband` ignores it and connects with a model query instead.

20. **Why is the same microphone stream sent to two services?**
    One track feeds the realtime WebRTC interview; a `MediaRecorder` separately creates chunks for Deepgram transcription.

21. **How frequently are Deepgram audio chunks emitted?**
    The recorder starts with a 250 ms timeslice and sends each available chunk while the socket is open.

22. **How are user messages saved?**
    Transcript text is POSTed to `/api/v1/session/user/response/:interviewId`, then stored as a `User` message.

23. **How are assistant messages saved?**
    On `response.done`, sideband code extracts `output_audio` transcript strings and creates an `Assistant` message.

24. **How does the live transcript reach React?**
    The hook polls the result route every three seconds and assigns its transcript response to state.

25. **What happens when End Interview is clicked?**
    The UI navigates to the result route; on unmount, hook cleanup stops recorder/tracks and closes sockets/peer connection.

26. **Does clicking End Interview tell the backend to stop?**
    No explicit finalize/stop API request is made; it is a client navigation and resource cleanup.

27. **When is Gemini scoring called?**
    The result GET route calls it whenever the loaded interview status is not `Done`, including calls from live transcript polling.

28. **What data does the evaluator receive?**
    The serialized saved messages, including type, message, and creation time, appended to a prompt requesting feedback and an integer score.

29. **How is Gemini output validated?**
    The response text is JSON-parsed and checked with Zod for string `feedback` and integer `score`.

30. **How is the result persisted?**
    The result route updates `Interview` with `Done`, feedback, and score after calculating the result.

31. **Why might the result page initially show a loading state?**
    The route sends its pre-evaluation response before saving Gemini's result; the next five-second poll can observe `Done`.

32. **What score scale does the application use?**
    Inconsistent scales: prompt asks for 0–10, while UI displays `/100` and applies 0–100 thresholds.

33. **How do client resources avoid leaking after the interview screen closes?**
    The hook effect cleanup clears timers, stops recording, closes the Deepgram socket, stops stream tracks, closes peer, and detaches audio.

34. **What environment variables are required on the server?**
    `DATABASE_URL`, `OPENAI_API_KEY`, and `GEMINI_API_KEY`, listed in `backend/.env.example`.

35. **What security concern exists in the browser integration?**
    The Deepgram API token is embedded in frontend source and therefore exposed to every browser user.

36. **What does CORS middleware do in this server?**
    `cors()` adds cross-origin response headers so the Vite frontend can call the Express API during local development.

37. **What role does Prisma provide?**
    It maps the PostgreSQL schema to typed models and handles queries, writes, relations, and migrations.

38. **What race condition can occur in scoring?**
    Multiple polling requests can read a non-Done status and each start an independent Gemini evaluation before any update completes.

39. **What would be a better API lifecycle for evaluation?**
    Persist `InProgress` at call start, explicitly finalize when the candidate ends, make finalization idempotent, and return evaluation state without starting work on GET.

40. **What would you improve before production?**
    Attach sideband with the real call ID, move Deepgram token issuance server-side, add PDF/DOCX parsing if needed, enforce one score scale, handle provider errors, add authentication/ownership, and make finalization idempotent.


This is the flow I would memorize for your project interview.
1. Pre-interview form
   
   User submits resume and GitHub URL.
2. Backend creates interview
   
   GitHub is scraped, interview metadata is stored in PostgreSQL and an interview ID is generated.
3. Interview page loads
   
   useParams() extracts the interview ID and passes it to useInterviewConnection().
4. Microphone permission
   
   getUserMedia() captures the user's microphone.
5. WebRTC handshake
   
   Browser creates SDP offer → Backend forwards it to OpenAI → OpenAI returns SDP answer → Browser establishes connection.
6. Sideband connection
   
   Backend connects to the same OpenAI session to receive and handle AI events.
7. Deepgram connection
   
   MediaRecorder sends audio chunks through WebSocket → Deepgram converts speech to text.
8. User message saved
   
   Axios POST → Express → Prisma → PostgreSQL.
9. AI responds
   
   OpenAI generates voice response → WebRTC sends audio to browser. Sideband can capture AI text for database storage.
10. Transcript updated
    
    Frontend polls backend → Retrieves conversations → Updates React state → UI displays messages.
11. Interview ends
    
    User clicks End Interview → Backend finalizes interview and calculates score → Frontend navigates to result page → Connections are cleaned u
