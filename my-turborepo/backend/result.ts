import { z } from "zod";
import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const outputSchema = z.object({
  feedback: z.string(),
  score: z.number().int(),
});

const RESULT_PROMPT = `
    You are an expert evaluator. Your job is to evaluate the users interview. Give them a score out of 10
    and also let them know any feedback you have about thier interview.

    Please return only a json which looks like this - 
    {
        feedback: string,
        score: number
    }

    DO NOT RETURN ANY OTHER TEXT
{{USER_TRANSCRIPT}}
`;
// This defines the structure of each interview message/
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
