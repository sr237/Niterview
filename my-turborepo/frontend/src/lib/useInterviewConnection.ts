import axios from "axios";
import { useEffect, useState } from "react";
import { BACKEND_URL } from "./config";

export interface TranscriptEntry {
  type: "User" | "Assistant";
  content: string;
  createdAt: string;
}
// There are four major responsibilities:
// 1. WebRTC: Establishes a real-time connection between the user and the AI.
// 2. Microphone: Captures the user's voice.
// 3. Deepgram: Converts the user's voice into text (Speech-to-Text).
// 4. Polling: Fetches the latest conversation transcript from PostgreSQL through your backend.
export function useInterviewConnection(interviewId: string | undefined) {
  const [connected, setConnected] = useState(false);
  const [userSpeaking, setUserSpeaking] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [status, setStatus] = useState("Connecting...");

  useEffect(() => {
    let peer: RTCPeerConnection | undefined;
    let media: MediaStream | undefined;
    let socket: WebSocket | undefined;
    let recorder: MediaRecorder | undefined;
    let speakingTimeout: ReturnType<typeof setTimeout> | undefined;
    let pollInterval: ReturnType<typeof setInterval> | undefined;
    let audio: HTMLAudioElement | undefined;

    async function connect() {
      audio = document.createElement("audio");
      audio.autoplay = true;
      peer = new RTCPeerConnection();

      peer.ontrack = (event) => {
        const stream = event.streams[0];
        if (!stream || !audio) return;

        audio.srcObject = stream;
        const track = stream.getAudioTracks()[0];
        if (track) {
          track.onunmute = () => setAiSpeaking(true);
          track.onmute = () => setAiSpeaking(false);
        }
      };
        //this is a browser api, It asks the user for microphone permission and returns a MediaStream
      media = await navigator.mediaDevices.getUserMedia({ audio: true });
      socket = new WebSocket("wss://api.deepgram.com/v1/listen", [
        "token",
        "7c778626b63b5e879f1ba39729216897cb645c63",
      ]);

//       Notice that the same microphone stream is used for two purposes.
// 1. Sending audio to the AI through WebRTC.
// 2. Sending audio to Deepgram for transcription.
      socket.onopen = () => {
        if (!media) return;
        recorder = new MediaRecorder(media, { mimeType: "audio/webm" }); 
        // means it generates audio chunks approximately every 250 milliseconds.
        recorder.start(250);
        recorder.addEventListener("dataavailable", (event) => {
          if (socket?.readyState === WebSocket.OPEN) socket.send(event.data);
        });
      };
        // Deepgram sends transcription results as JSON.
      socket.onmessage = (event) => {
        const data = JSON.parse(event.data);
        const message = data.channel?.alternatives?.[0]?.transcript;
        if (!message) return;

        setUserSpeaking(true);
        if (speakingTimeout) clearTimeout(speakingTimeout);
        speakingTimeout = setTimeout(() => setUserSpeaking(false), 1500);
        void axios.post(
          `${BACKEND_URL}/api/v1/session/user/response/${interviewId}`,
          { message },
        );
      };

      // Sending audio to the AI using WebRTC
      const audioTrack = media.getAudioTracks()[0];
      if (audioTrack) peer.addTrack(audioTrack, media);
      //Creating SDP offer
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      const response = await fetch(
        `${BACKEND_URL}/api/v1/session/${interviewId}`,
        {
          method: "POST",
          body: offer.sdp,
          headers: { "Content-Type": "application/sdp" },
        },
      );

      await peer.setRemoteDescription({
        type: "answer",
        sdp: await response.text(),
      });
      setConnected(true);
      setStatus("Interview in progress");


//       Every 3 seconds:
// 1. Frontend sends a GET request.
// 2. Backend fetches the interview transcript.
// 3. Transcript is returned.
// 4. React state is updated.
// 5. UI displays the latest conversation.
      pollInterval = setInterval(async () => {
        try {
          const result = await axios.get(
            `${BACKEND_URL}/api/v1/result/${interviewId}`,
          );
          if (result.data.transcript) setTranscript(result.data.transcript);
        } catch {
          // A brief polling failure should not end the interview.
        }
      }, 3000);
    }

    void connect();

    return () => {
      if (speakingTimeout) clearTimeout(speakingTimeout);
      if (pollInterval) clearInterval(pollInterval);
      recorder?.stop();
      socket?.close();
      media?.getTracks().forEach((track) => track.stop());
      peer?.close();
      if (audio) audio.srcObject = null;
    };
  }, [interviewId]);

  return { connected, userSpeaking, aiSpeaking, transcript, status };
}
