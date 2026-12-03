import { useEffect, useState } from "react";
import axios from "axios";
import { BACKEND_URL } from "@/lib/config";
import { useNavigate, useParams } from "react-router";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "./ui/card";
import { Button } from "./ui/button";
import {
  Bot,
  CheckCircle2,
  Loader2,
  MessageSquare,
  RotateCcw,
  Star,
  User,
} from "lucide-react";

interface TranscriptEntry {
  type: "User" | "Assistant";
  content: string;
  createdAt: string;
}

interface ResultData {
  score: number;
  feedback: string;
  transcript: TranscriptEntry[];
  status: "InProgress" | "Done" | "Pre";
}

export function Result() {
  const { interviewId } = useParams();
  const navigate = useNavigate();
  const [result, setResult] = useState<ResultData>({
    score: 0,
    feedback: "",
    transcript: [],
    status: "Pre",
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchResult = () => {
      axios
        .get(`${BACKEND_URL}/api/v1/result/${interviewId}`)
        .then((res) => {
          setResult(res.data);
          setLoading(false);
        })
        .catch(() => setLoading(false));
    };

    fetchResult();

    const intervalId = setInterval(() => {
      axios.get(`${BACKEND_URL}/api/v1/result/${interviewId}`).then((res) => {
        setResult(res.data);
        if (res.data.status === "Done") {
          clearInterval(intervalId);
        }
      });
    }, 5000);

    return () => clearInterval(intervalId);
  }, [interviewId]);

  const isDone = result.status === "Done";
  const sortedTranscript = [...result.transcript].sort(
    (a, b) =>
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );

  function scoreColor(score: number) {
    if (score >= 80) return "text-emerald-400";
    if (score >= 60) return "text-yellow-400";
    return "text-red-400";
  }

  function scoreLabel(score: number) {
    if (score >= 80) return "Excellent";
    if (score >= 60) return "Good";
    if (score >= 40) return "Fair";
    return "Needs Improvement";
  }

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 py-10 px-6">
      <div className="max-w-3xl mx-auto space-y-8">
        <div className="text-center space-y-2">
          <h1 className="text-3xl font-bold text-white">Interview Results</h1>
          <p className="text-slate-400">
            {isDone
              ? "Your interview has been evaluated."
              : "Analyzing your interview..."}
          </p>
        </div>

        {loading || !isDone ? (
          <Card className="border-slate-700/50 bg-slate-900/60 backdrop-blur-sm">
            <CardContent className="flex flex-col items-center justify-center py-16 gap-4">
              <Loader2 className="w-10 h-10 text-indigo-400 animate-spin" />
              <p className="text-slate-400 text-lg">
                {loading
                  ? "Loading results..."
                  : "AI is scoring your interview. This may take a moment."}
              </p>
              <p className="text-sm text-slate-500">
                Status: {result.status}
              </p>
            </CardContent>
          </Card>
        ) : (
          <>
            <Card className="border-slate-700/50 bg-slate-900/60 backdrop-blur-sm overflow-hidden">
              <CardHeader className="text-center pb-2">
                <div className="flex items-center justify-center gap-2 mb-2">
                  <CheckCircle2 className="w-6 h-6 text-emerald-400" />
                  <CardTitle className="text-white text-xl">
                    Interview Complete
                  </CardTitle>
                </div>
                <CardDescription className="text-slate-400">
                  Here's how you performed
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col items-center py-6 gap-2">
                <div className="relative">
                  <Star
                    className={`w-16 h-16 ${scoreColor(result.score)} fill-current opacity-20 absolute -top-2 -left-2`}
                  />
                  <span
                    className={`text-7xl font-bold ${scoreColor(result.score)}`}
                  >
                    {result.score}
                  </span>
                  <span className="text-2xl text-slate-500 font-medium">
                    /100
                  </span>
                </div>
                <p
                  className={`text-lg font-semibold mt-2 ${scoreColor(result.score)}`}
                >
                  {scoreLabel(result.score)}
                </p>
              </CardContent>
            </Card>

            {result.feedback && (
              <Card className="border-slate-700/50 bg-slate-900/60 backdrop-blur-sm">
                <CardHeader>
                  <CardTitle className="text-white flex items-center gap-2 text-lg">
                    <MessageSquare className="w-5 h-5 text-indigo-400" />
                    AI Feedback
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {result.feedback}
                  </p>
                </CardContent>
              </Card>
            )}

            {sortedTranscript.length > 0 && (
              <Card className="border-slate-700/50 bg-slate-900/60 backdrop-blur-sm">
                <CardHeader>
                  <CardTitle className="text-white flex items-center gap-2 text-lg">
                    <MessageSquare className="w-5 h-5 text-indigo-400" />
                    Full Transcript
                  </CardTitle>
                  <CardDescription className="text-slate-400">
                    {sortedTranscript.length} messages
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4 max-h-96 overflow-y-auto">
                  {sortedTranscript.map((entry, i) => {
                    const isAi = entry.type === "Assistant";
                    return (
                      <div key={i} className="flex gap-3">
                        <div
                          className={`w-8 h-8 rounded-full flex-shrink-0 flex items-center justify-center ${
                            isAi ? "bg-indigo-500/20" : "bg-emerald-500/20"
                          }`}
                        >
                          {isAi ? (
                            <Bot className="w-4 h-4 text-indigo-400" />
                          ) : (
                            <User className="w-4 h-4 text-emerald-400" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-slate-500 mb-1">
                            {isAi ? "AI Interviewer" : "You"} ·{" "}
                            {new Date(entry.createdAt).toLocaleTimeString()}
                          </p>
                          <p className="text-slate-300 text-sm leading-relaxed">
                            {entry.content}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            )}
          </>
        )}

        <div className="flex justify-center pt-2">
          <Button
            onClick={() => navigate("/")}
            variant="outline"
            className="gap-2 border-slate-600 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <RotateCcw className="w-4 h-4" />
            Start New Interview
          </Button>
        </div>
      </div>
    </div>
  );
}
