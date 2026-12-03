import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./ui/card";
import { useState } from "react";
import { toast } from "sonner";
import axios from "axios";
import { BACKEND_URL } from "@/lib/config";
import { useNavigate } from "react-router";
import { Bot, Link, Mic, Sparkles } from "lucide-react";

export function Form() {
  const [github, setGithub] = useState("");
  const [resume, setResume] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  async function onSubmit() {
    if (!github.trim() && !resume.trim()) {
      toast.error("Add a GitHub profile or upload a text resume");
      return;
    }
    setLoading(true);
    try {
      const response = await axios.post(`${BACKEND_URL}/api/v1/pre-interview`, {
        github: github.trim(),
        resume,
      });
      navigate(`/interview/${response.data.id}`);
    } catch {
      toast.error("Failed to start interview. Please try again.");
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 flex items-center justify-center p-6">
      <div className="w-full max-w-lg space-y-8">
        <div className="text-center space-y-3">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-indigo-500/20 border border-indigo-500/30 mb-2">
            <Bot className="w-8 h-8 text-indigo-400" />
          </div>
          <h1 className="text-4xl font-bold tracking-tight text-white">
            AI Interview
          </h1>
          <p className="text-slate-400 text-lg">
            Practice technical interviews powered by AI — tailored to your GitHub
            profile and resume.
          </p>
        </div>

        <Card className="border-slate-700/50 bg-slate-900/60 backdrop-blur-sm shadow-2xl">
          <CardHeader>
            <CardTitle className="text-white flex items-center gap-2">
              <Link className="w-5 h-5 text-indigo-400" />
              Start Your Interview
            </CardTitle>
            <CardDescription className="text-slate-400">
              Add a GitHub profile, a text resume, or both to personalize your
              interview.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <Label htmlFor="github" className="text-slate-300">
                GitHub Profile URL (optional)
              </Label>
              <Input
                id="github"
                placeholder="https://github.com/yourusername"
                value={github}
                onChange={(e) => setGithub(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && onSubmit()}
                className="bg-slate-800/50 border-slate-600 text-white placeholder:text-slate-500 focus-visible:border-indigo-500"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="resume" className="text-slate-300">
                Resume (optional, .txt/.md/.text)
              </Label>
              <Input
                id="resume"
                type="file"
                accept=".txt,.md,.text,text/plain"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) {
                    setResume("");
                    return;
                  }
                  if (file.size > 1024 * 1024) {
                    toast.error("Resume must be 1 MB or smaller");
                    e.target.value = "";
                    setResume("");
                    return;
                  }
                  setResume(await file.text());
                }}
                className="bg-slate-800/50 border-slate-600 text-white file:text-slate-300"
              />
            </div>

            <Button
              disabled={loading}
              onClick={onSubmit}
              className="w-full h-11 bg-indigo-600 hover:bg-indigo-500 text-white font-medium"
            >
              {loading ? (
                <span className="flex items-center gap-2">
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Preparing interview...
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  <Mic className="w-4 h-4" />
                  Start Interview
                </span>
              )}
            </Button>
          </CardContent>
        </Card>

        <div className="grid grid-cols-3 gap-4 text-center">
          {[
            { icon: Link, label: "GitHub Analysis" },
            { icon: Mic, label: "Voice Interview" },
            { icon: Sparkles, label: "AI Feedback" },
          ].map(({ icon: Icon, label }) => (
            <div
              key={label}
              className="flex flex-col items-center gap-2 p-3 rounded-xl bg-slate-800/30 border border-slate-700/40"
            >
              <Icon className="w-5 h-5 text-indigo-400" />
              <span className="text-xs text-slate-400">{label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
