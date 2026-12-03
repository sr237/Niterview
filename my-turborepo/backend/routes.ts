import { Router } from "express";
import { prisma } from "./db";
import { calculateResult } from "./result";
import { initSideband } from "./sideband";
import { scrapeGitHub } from "./github";
import { PreInterviewBody } from "./types";

export const router = Router();

router.post("/api/v1/pre-interview", async (req, res) => {
  const parsedBody = PreInterviewBody.safeParse(req.body);

  if (!parsedBody.success) {
    res.status(411).json({ message: "Incorrect body" });
    return;
  }

  const github = parsedBody.data.github.trim();
  let githubData: Awaited<ReturnType<typeof scrapeGitHub>> = [];
  if (github) {
    const match = github.match(/^https?:\/\/github\.com\/([^/]+)\/?$/i);
    if (!match) {
      res.status(400).json({ message: "Enter a valid GitHub profile URL" });
      return;
    }
    githubData = await scrapeGitHub(match[1]!);
  }

  const interview = await prisma.interview.create({
    data: {
      githubMetadata: JSON.stringify({ repositories: githubData, resume: parsedBody.data.resume.trim() }),
      status: "Pre",
    },
  });

  res.json({ id: interview.id });
});


router.post("/api/v1/session/:interviewId", async (req, res) => {
  const session = JSON.stringify({
    type: "realtime",
    model: "gpt-realtime",
    audio: { output: { voice: "marin" } },
  });
  const formData = new FormData();
  formData.set("sdp", req.body);
  formData.set("session", session);

  try {
    const response = await fetch("https://api.openai.com/v1/realtime/calls", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "OpenAI-Safety-Identifier": "hashed-user-id",
      },
      body: formData,
    });

    const callId = response.headers.get("Location")?.split("/").pop();
    if (!response.ok || !callId) {
      res.status(502).send("Could not start the OpenAI call");
      return;
    }

    const answerSdp = await response.text();
    res.send(answerSdp);
    void initSideband(callId, req.params.interviewId);
  } catch (error) {
    console.error("Realtime session error:", error);
    res.status(500).json({ error: "Failed to generate token" });
  }
});

// User speaks through the browser microphone.
// Audio is transcribed into text using Deepgram.
// Frontend sends the transcript to your backend.
// Your /api/v1/session/user/response/:interviewId endpoint receives it.
router.post("/api/v1/session/user/response/:interviewId", async (req, res) => {
  const interviewId = req.params.interviewId;
  const message = req.body?.message;

  if (typeof message !== "string") {
    res.status(400).json({ message: "Message must be text" });
    return;
  }

  await prisma.message.create({
    data: { interviewId, type: "User", message },
  });

  res.json({ message: "Message saved" });
});



router.get("/api/v1/result/:interviewId", async (req, res) => {
  const interview = await prisma.interview.findUnique({
    where: { id: req.params.interviewId },
    include: { conversations: true },
  });

  if (!interview) {
    res.status(411).json({ message: "Interview not found" });
    return;
  }

  res.json(toResultResponse(interview));

  if (interview.status !== "Done") {
    const result = await calculateResult(interview.conversations); // calculateResult from result.ts
    await prisma.interview.update({
      where: { id: interview.id },
      data: {
        status: "Done",
        feedback: result.feedback,
        score: result.score,
      },
    });
  }
});

function toResultResponse(interview: {
  score: number;
  feedback: string | null;
  conversations: { type: string; message: string; createdAt: Date }[];
  status: string;
}) {
  return {
    score: interview.score,
    feedback: interview.feedback,
    transcript: interview.conversations.map((message) => ({
      type: message.type,
      content: message.message,
      createdAt: message.createdAt,
    })),
    status: interview.status,
  };
}

