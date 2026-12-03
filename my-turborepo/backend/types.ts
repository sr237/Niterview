import z from "zod";

export const PreInterviewBody = z.object({
  github: z.string().optional().default(""),
  resume: z.string().max(1_000_000).optional().default(""),
}).refine((body) => body.github.trim().length > 0 || body.resume.trim().length > 0);
