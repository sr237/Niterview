import { z } from "zod";
import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const outputSchema = z.object({
  feedback: z.string(),
  score: z.number().int(),
});

const RESULT_PROMPT = `
You are an expert evaluator. Evaluate the user's interview, give a score out of 10,
and provide feedback about the interview.

Return only JSON in this format:
{
  "feedback": "string",
  "score": 0
}

Interview transcript:
{{USER_TRANSCRIPT}}
`;

type InterviewMessage = {
  type: "Assistant" | "User";
  message: string;
  createdAt: Date;
};

export async function calculateResult(messages: InterviewMessage[]) {
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: RESULT_PROMPT.replace("{{USER_TRANSCRIPT}}", JSON.stringify(messages)),
      config: { responseMimeType: "application/json" },
    });
  return outputSchema.parse(JSON.parse(response.text ?? ""));
}
