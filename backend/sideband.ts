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

  const url = `wss://api.openai.com/v1/realtime?call_id=${callId}`;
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
          instructions: `Conduct an interview in English using questions based on this GitHub data. Give feedback on answers and a score at the end. GitHub data: ${interview.githubMetadata}`,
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
