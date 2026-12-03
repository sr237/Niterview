import WebSocket from "ws";
import { prisma } from "./db";

type RealtimeEvent = {
  type: string;
  response?: {
    output?: { content?: { type: string; transcript?: string }[] }[];
  };
};

export async function initSideband(callId: string, interviewId: string) {
  const interview = await prisma.interview.findUnique({
    where: { id: interviewId },
  });
  if (!interview) return;

  const url = "wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1";
  const socket = new WebSocket(url, {
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "OpenAI-Safety-Identifier": "hashed-user-id",
    },
  });

  socket.on("open", () => {
    socket.send(
      JSON.stringify({
        type: "session.update",
        session: {
          type: "realtime",
          instructions: `Use English only. Conduct a technical interview using the candidate's supplied profile context. Ask questions about relevant projects and experience, follow up on answers, and do not claim details that are absent from the context. Candidate context (GitHub repositories and resume when provided): ${interview.githubMetadata}`,
        },
      }),
    );
  });

  socket.on("message", async (rawMessage) => {
    const event = JSON.parse(rawMessage.toString()) as RealtimeEvent;
    if (event.type !== "response.done") return;

    const output = event.response?.output ?? [];
    const assistantMessage = output
      .flatMap((item) => item.content ?? [])
      .filter((item) => item.type === "output_audio")
      .map((item) => item.transcript ?? "")
      .filter(Boolean)
      .join(" ");

    if (!assistantMessage) return;
    await prisma.message.create({
      data: { interviewId, type: "Assistant", message: assistantMessage },
    });
  });
}
