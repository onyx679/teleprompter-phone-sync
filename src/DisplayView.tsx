import { useEffect, useRef, useState, type ReactNode } from "react";
import { Maximize2, Mic, MicOff, Pause, Play } from "lucide-react";
import { currentRoomFromUrl, normalizeRoomId, setRoomInUrl } from "./room";
import { findSpeechMatch, tokenizeScript, type ScriptToken } from "./speechSync";
import { useRoomSocket } from "./useRoomSocket";

const pixelsPerSecond = (speed: number): number => 28 * speed;

type SpeechRecognitionConstructor = new () => SpeechRecognition;

type SpeechRecognition = EventTarget & {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
};

type SpeechRecognitionEvent = {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
};

type SpeechRecognitionErrorEvent = {
  error: string;
};

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

export const DisplayView = () => {
  const [roomInput, setRoomInput] = useState(currentRoomFromUrl());
  const [roomId, setRoomId] = useState(currentRoomFromUrl());
  const [voiceStatus, setVoiceStatus] = useState<"unsupported" | "idle" | "listening" | "error">(
    typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition) ? "idle" : "unsupported"
  );
  const [recognizedText, setRecognizedText] = useState("");
  const [activeTokenIndex, setActiveTokenIndex] = useState(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const scrollPositionRef = useRef(0);
  const reportRef = useRef(0);
  const lastReportedProgressRef = useRef(-1);
  const remoteUpdateRef = useRef(0);
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const tokenRefs = useRef(new Map<number, HTMLSpanElement>());
  const socket = useRoomSocket(roomId || "DEMO", "display");
  const stateRef = useRef(socket.state);
  const sendRef = useRef(socket.send);
  const scriptTokens = tokenizeScript(socket.state.text);
  const nextToken = scriptTokens[activeTokenIndex];

  useEffect(() => {
    stateRef.current = socket.state;
    sendRef.current = socket.send;
  }, [socket.state, socket.send]);

  useEffect(() => {
    setActiveTokenIndex((index) => Math.min(index, Math.max(0, scriptTokens.length - 1)));
  }, [scriptTokens.length]);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }

    if (socket.state.updatedBy === "display") {
      return;
    }

    const maxScroll = Math.max(1, element.scrollHeight - element.clientHeight);
    remoteUpdateRef.current = performance.now();
    scrollPositionRef.current = socket.state.progress * maxScroll;
    element.scrollTop = scrollPositionRef.current;
  }, [socket.state.progress, socket.state.text, socket.state.updatedAt, socket.state.updatedBy]);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const element = scrollRef.current;
      const state = stateRef.current;
      if (element) {
        const maxScroll = Math.max(1, element.scrollHeight - element.clientHeight);
        const justAppliedRemote = now - remoteUpdateRef.current < 160;

        if (!state.paused && !justAppliedRemote) {
          const delta = ((now - last) / 1000) * pixelsPerSecond(state.speed);
          scrollPositionRef.current = Math.min(maxScroll, scrollPositionRef.current + delta);
          element.scrollTop = scrollPositionRef.current;
        } else {
          scrollPositionRef.current = element.scrollTop;
        }

        if (now - reportRef.current > 500) {
          const progress = Math.min(1, Math.max(0, element.scrollTop / maxScroll));
          if (Math.abs(progress - lastReportedProgressRef.current) > 0.002) {
            sendRef.current({ type: "display_progress", progress });
            lastReportedProgressRef.current = progress;
          }
          reportRef.current = now;
        }
      }

      last = now;
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
    };
  }, []);

  const jumpToToken = (tokenIndex: number) => {
    const element = scrollRef.current;
    const tokenElement = tokenRefs.current.get(tokenIndex);
    if (!element || !tokenElement) {
      return;
    }

    const maxScroll = Math.max(1, element.scrollHeight - element.clientHeight);
    const target = Math.min(maxScroll, Math.max(0, tokenElement.offsetTop - element.clientHeight * 0.34));
    remoteUpdateRef.current = performance.now();
    scrollPositionRef.current = target;
    element.scrollTop = target;
    const progress = target / maxScroll;
    sendRef.current({ type: "display_progress", progress });
    lastReportedProgressRef.current = progress;
  };

  const handleTranscript = (transcript: string) => {
    setRecognizedText(transcript);
    const match = findSpeechMatch(scriptTokens, transcript, activeTokenIndex);
    if (!match) {
      return;
    }

    setActiveTokenIndex(match.tokenIndex);
    jumpToToken(match.tokenIndex);
  };

  const toggleVoiceSync = () => {
    if (voiceStatus === "unsupported") {
      return;
    }

    if (voiceStatus === "listening") {
      recognitionRef.current?.stop();
      setVoiceStatus("idle");
      return;
    }

    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Recognition) {
      setVoiceStatus("unsupported");
      return;
    }

    const recognition = new Recognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language || "zh-CN";
    recognition.onresult = (event) => {
      let transcript = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        transcript += event.results[index][0].transcript;
      }
      handleTranscript(transcript);
    };
    recognition.onerror = () => setVoiceStatus("error");
    recognition.onend = () => {
      if (recognitionRef.current === recognition) {
        setVoiceStatus("idle");
      }
    };

    recognitionRef.current = recognition;
    setRecognizedText("");
    setVoiceStatus("listening");
    recognition.start();
  };

  const renderScript = (text: string, tokens: ScriptToken[]) => {
    const parts: ReactNode[] = [];
    let cursor = 0;
    tokens.forEach((token) => {
      if (token.start > cursor) {
        parts.push(text.slice(cursor, token.start));
      }
      parts.push(
        <span
          key={token.index}
          ref={(element) => {
            if (element) {
              tokenRefs.current.set(token.index, element);
            } else {
              tokenRefs.current.delete(token.index);
            }
          }}
          className={token.index === activeTokenIndex ? "speech-token active" : "speech-token"}
        >
          {text.slice(token.start, token.end)}
        </span>
      );
      cursor = token.end;
    });

    if (cursor < text.length) {
      parts.push(text.slice(cursor));
    }

    return parts;
  };

  const join = () => {
    const normalized = normalizeRoomId(roomInput);
    if (!normalized) {
      return;
    }
    setRoomId(normalized);
    setRoomInput(normalized);
    setRoomInUrl(normalized);
  };

  const requestFullscreen = () => {
    void document.documentElement.requestFullscreen?.();
  };

  if (!roomId) {
    return (
      <main className="join-screen">
        <div className="join-card">
          <h1>输入房间码</h1>
          <p>在电脑控制台创建房间后，把房间码填到这里。</p>
          <input value={roomInput} onChange={(event) => setRoomInput(event.target.value)} autoFocus />
          <button type="button" onClick={join}>进入提词器</button>
        </div>
      </main>
    );
  }

  return (
    <main className={`display-screen ${socket.state.theme} ${socket.state.mirror ? "mirrored" : ""} ${socket.state.paused ? "" : "playing"}`}>
      <div className="display-topbar">
        <span>{roomId}</span>
        <span className={socket.status === "open" ? "connected" : "disconnected"}>{socket.status}</span>
        <button type="button" onClick={requestFullscreen} aria-label="全屏">
          <Maximize2 size={16} />
        </button>
        <button
          type="button"
          onClick={() => socket.send({ type: "set_paused", paused: !socket.state.paused })}
          aria-label={socket.state.paused ? "开始" : "暂停"}
        >
          {socket.state.paused ? <Play size={16} /> : <Pause size={16} />}
        </button>
        <button
          type="button"
          onClick={toggleVoiceSync}
          aria-label={voiceStatus === "listening" ? "关闭语音跟读" : "开启语音跟读"}
          className={voiceStatus === "listening" ? "voice-on" : ""}
        >
          {voiceStatus === "listening" ? <MicOff size={16} /> : <Mic size={16} />}
        </button>
      </div>

      <div className={`voice-cue ${socket.state.mirror ? "mirrored" : ""}`}>
        <span>{voiceStatus === "unsupported" ? "此浏览器不支持语音识别" : voiceStatus === "listening" ? "正在听" : "语音跟读"}</span>
        <strong>{nextToken ? `下一个：${nextToken.raw}` : "没有下一个词"}</strong>
        {recognizedText ? <em>{recognizedText}</em> : null}
      </div>

      <div className="display-progress" style={{ transform: `scaleX(${socket.state.progress})` }} />

      <section ref={scrollRef} className="teleprompter-scroll" aria-label="提词内容">
        <article
          className="teleprompter-copy"
          style={{
            fontSize: `${socket.state.fontSize}px`,
            lineHeight: socket.state.lineHeight
          }}
        >
          {renderScript(socket.state.text, scriptTokens)}
        </article>
      </section>
    </main>
  );
};
