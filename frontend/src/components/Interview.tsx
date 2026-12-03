import { Button } from "../components/ui/button";
import { useNavigate, useParams } from "react-router";
import { Bot, Mic, PhoneOff, User } from "lucide-react";
import { useInterviewConnection } from "@/lib/useInterviewConnection";

function SpeakerCard({
  role,
  isSpeaking,
  label,
}: {
  role: "ai" | "user";
  isSpeaking: boolean;
  label: string;
}) {
  const isAi = role === "ai";

  return (
    <div
      className={`relative flex flex-col items-center gap-4 p-8 rounded-2xl border-2 transition-all duration-300 ${
        isSpeaking
          ? isAi
            ? "border-indigo-400 bg-indigo-500/10 shadow-lg shadow-indigo-500/20 scale-[1.02]"
            : "border-emerald-400 bg-emerald-500/10 shadow-lg shadow-emerald-500/20 scale-[1.02]"
          : "border-slate-700/60 bg-slate-800/40"
      }`}
    >
      {isSpeaking && (
        <div className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none">
          <div
            className={`absolute inset-0 animate-pulse opacity-20 ${
              isAi ? "bg-indigo-500" : "bg-emerald-500"
            }`}
          />
        </div>
      )}

      <div
        className={`relative w-24 h-24 rounded-full flex items-center justify-center transition-all duration-300 ${
          isSpeaking
            ? isAi
              ? "bg-indigo-500/30 ring-4 ring-indigo-400/50"
              : "bg-emerald-500/30 ring-4 ring-emerald-400/50"
            : "bg-slate-700/50 ring-2 ring-slate-600/50"
        }`}
      >
        {isAi ? (
          <Bot
            className={`w-10 h-10 transition-colors ${isSpeaking ? "text-indigo-300" : "text-slate-400"}`}
          />
        ) : (
          <User
            className={`w-10 h-10 transition-colors ${isSpeaking ? "text-emerald-300" : "text-slate-400"}`}
          />
        )}

        {isSpeaking && (
          <span className="absolute -bottom-1 -right-1 flex h-5 w-5">
            <span
              className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                isAi ? "bg-indigo-400" : "bg-emerald-400"
              }`}
            />
            <span
              className={`relative inline-flex rounded-full h-5 w-5 items-center justify-center ${
                isAi ? "bg-indigo-500" : "bg-emerald-500"
              }`}
            >
              <Mic className="w-3 h-3 text-white" />
            </span>
          </span>
        )}
      </div>

      <div className="text-center space-y-1">
        <p className="text-white font-semibold text-lg">{label}</p>
        <p
          className={`text-sm font-medium ${
            isSpeaking
              ? isAi
                ? "text-indigo-400"
                : "text-emerald-400"
              : "text-slate-500"
          }`}
        >
          {isSpeaking ? "Speaking..." : "Listening"}
        </p>
      </div>

      {isSpeaking && (
        <div className="flex items-end gap-1 h-8">
          {[...Array(5)].map((_, i) => (
            <div
              key={i}
              className={`w-1.5 rounded-full animate-pulse ${
                isAi ? "bg-indigo-400" : "bg-emerald-400"
              }`}
              style={{
                height: `${12 + Math.random() * 20}px`,
                animationDelay: `${i * 0.15}s`,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function Interview() {
  const { interviewId } = useParams();
  const navigate = useNavigate();
  const { connected, userSpeaking, aiSpeaking, transcript, status } =
    useInterviewConnection(interviewId);

  function endInterview() {
    navigate(`/result/${interviewId}`);
  }

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 flex flex-col">
      <header className="flex items-center justify-between px-8 py-5 border-b border-slate-700/50">
        <div className="flex items-center gap-3">
          <div className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
          <span className="text-white font-medium">Live Interview</span>
        </div>
        <span className="text-sm text-slate-400">{status}</span>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center px-6 py-10 gap-10">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-3xl">
          <SpeakerCard
            role="ai"
            isSpeaking={aiSpeaking}
            label="AI Interviewer"
          />
          <SpeakerCard
            role="user"
            isSpeaking={userSpeaking}
            label="You"
          />
        </div>

        {!connected && (
          <div className="flex items-center gap-3 text-slate-400">
            <span className="w-5 h-5 border-2 border-indigo-400/30 border-t-indigo-400 rounded-full animate-spin" />
            Connecting to interview session...
          </div>
        )}

        {transcript.length > 0 && (
          <div className="w-full max-w-3xl rounded-2xl border border-slate-700/50 bg-slate-900/60 backdrop-blur-sm p-6 max-h-64 overflow-y-auto space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-4">
              Live Transcript
            </p>
            {transcript.map((entry, i) => (
              <div
                key={i}
                className={`flex gap-3 ${entry.type === "Assistant" ? "justify-start" : "justify-end"}`}
              >
                <div
                  className={`max-w-[80%] px-4 py-2.5 rounded-2xl text-sm leading-relaxed ${
                    entry.type === "Assistant"
                      ? "bg-indigo-500/20 text-indigo-100 rounded-tl-sm"
                      : "bg-emerald-500/20 text-emerald-100 rounded-tr-sm"
                  }`}
                >
                  <span className="text-xs font-semibold opacity-60 block mb-0.5">
                    {entry.type === "Assistant" ? "AI" : "You"}
                  </span>
                  {entry.content}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      <footer className="flex items-center justify-center px-8 py-6 border-t border-slate-700/50">
        <Button
          onClick={endInterview}
          variant="destructive"
          className="gap-2 px-8 h-11"
        >
          <PhoneOff className="w-4 h-4" />
          End Interview
        </Button>
      </footer>
    </div>
  );
}
