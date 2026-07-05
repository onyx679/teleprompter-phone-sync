import { useEffect, useMemo, useRef, useState } from "react";
import { MonitorSmartphone, Pause, Play, QrCode, RotateCcw, Send, Smartphone, Type } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { currentRoomFromUrl, displayUrl, normalizeRoomId, setRoomInUrl } from "./room";
import { useRoomSocket } from "./useRoomSocket";

const createRoom = async (): Promise<string> => {
  const response = await fetch("/api/room", { method: "POST" });
  if (!response.ok) {
    throw new Error("Failed to create room.");
  }
  const payload = (await response.json()) as { roomId: string };
  return payload.roomId;
};

export const ControllerView = () => {
  const [roomId, setRoomId] = useState(currentRoomFromUrl());
  const [draftRoom, setDraftRoom] = useState(roomId);
  const [textDraft, setTextDraft] = useState("");
  const [liveSync, setLiveSync] = useState(true);
  const firstDraftRef = useRef(true);
  const socket = useRoomSocket(roomId || "DEMO", "controller");
  const phoneUrl = useMemo(() => displayUrl(roomId || "DEMO"), [roomId]);

  useEffect(() => {
    if (!roomId) {
      void createRoom().then((nextRoom) => {
        setRoomId(nextRoom);
        setDraftRoom(nextRoom);
        setRoomInUrl(nextRoom);
      });
    }
  }, [roomId]);

  useEffect(() => {
    setTextDraft(socket.state.text);
  }, [socket.state.text]);

  const joinRoom = () => {
    const normalized = normalizeRoomId(draftRoom);
    if (!normalized) {
      return;
    }
    setRoomId(normalized);
    setDraftRoom(normalized);
    setRoomInUrl(normalized);
  };

  const sendText = (preserveProgress = false) => {
    socket.send({ type: "update_text", text: textDraft, preserveProgress });
  };

  useEffect(() => {
    if (!liveSync) {
      return;
    }

    if (firstDraftRef.current) {
      firstDraftRef.current = false;
      return;
    }

    const timer = window.setTimeout(() => {
      sendText(true);
    }, 80);

    return () => window.clearTimeout(timer);
  }, [liveSync, textDraft]);

  return (
    <main className="controller-shell">
      <aside className="control-sidebar">
        <div className="brand-row">
          <MonitorSmartphone size={22} />
          <div>
            <h1>公网远程提词器</h1>
            <p>电脑控制，手机实时显示</p>
          </div>
        </div>

        <section className="panel room-panel">
          <div className="panel-title">
            <QrCode size={18} />
            <span>房间连接</span>
          </div>
          <div className="room-code">{roomId || "创建中"}</div>
          <div className="join-row">
            <input value={draftRoom} onChange={(event) => setDraftRoom(event.target.value)} placeholder="输入房间码" />
            <button type="button" onClick={joinRoom}>加入</button>
          </div>
          <div className="qr-wrap">
            <QRCodeSVG value={phoneUrl} size={156} level="M" />
          </div>
          <a className="display-link" href={phoneUrl} target="_blank" rel="noreferrer">
            打开手机显示页
          </a>
        </section>

        <section className="panel status-panel">
          <div className="status-row">
            <span>连接</span>
            <strong className={`dot-label ${socket.status === "open" ? "online" : ""}`}>{socket.status}</strong>
          </div>
          <div className="status-row">
            <span>控制端</span>
            <strong>{socket.controllerCount}</strong>
          </div>
          <div className="status-row">
            <span>手机端</span>
            <strong>{socket.displayCount}</strong>
          </div>
        </section>
      </aside>

      <section className="editor-column">
        <div className="editor-toolbar">
          <div>
            <h2>稿件编辑</h2>
            <p>修改后发送，手机端会通过公网同步更新。</p>
          </div>
          <div className="toolbar-actions">
            <button
              type="button"
              className={liveSync ? "ghost-button sync-active" : "ghost-button"}
              onClick={() => setLiveSync((value) => !value)}
            >
              实时同步{liveSync ? "开" : "关"}
            </button>
            <button type="button" className="ghost-button" onClick={() => sendText(true)}>
              <RotateCcw size={17} />
              保持进度更新
            </button>
            <button type="button" className="primary-button" onClick={() => sendText(false)}>
              <Send size={17} />
              发送到手机
            </button>
          </div>
        </div>

        <textarea
          className="script-editor"
          value={textDraft}
          onChange={(event) => setTextDraft(event.target.value)}
          spellCheck={false}
        />
      </section>

      <aside className="settings-column">
        <section className="panel transport-panel">
          <div className="panel-title">
            <Smartphone size={18} />
            <span>播放控制</span>
          </div>
          <button
            type="button"
            className="play-button"
            onClick={() => socket.send({ type: "set_paused", paused: !socket.state.paused })}
          >
            {socket.state.paused ? <Play size={22} /> : <Pause size={22} />}
            {socket.state.paused ? "开始滚动" : "暂停滚动"}
          </button>

          <label className="range-control">
            <span>速度 {socket.state.speed.toFixed(1)}x</span>
            <input
              type="range"
              min="0.2"
              max="5"
              step="0.1"
              value={socket.state.speed}
              onChange={(event) => socket.send({ type: "set_speed", speed: Number(event.target.value) })}
            />
          </label>

          <label className="range-control">
            <span>进度 {Math.round(socket.state.progress * 100)}%</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.001"
              value={socket.state.progress}
              onChange={(event) => socket.send({ type: "jump_to_progress", progress: Number(event.target.value) })}
            />
          </label>
        </section>

        <section className="panel display-settings">
          <div className="panel-title">
            <Type size={18} />
            <span>手机显示</span>
          </div>
          <label className="range-control">
            <span>字号 {socket.state.fontSize}px</span>
            <input
              type="range"
              min="22"
              max="88"
              step="1"
              value={socket.state.fontSize}
              onChange={(event) => socket.send({ type: "set_display", fontSize: Number(event.target.value) })}
            />
          </label>
          <label className="range-control">
            <span>行距 {socket.state.lineHeight.toFixed(2)}</span>
            <input
              type="range"
              min="1.15"
              max="2.2"
              step="0.05"
              value={socket.state.lineHeight}
              onChange={(event) => socket.send({ type: "set_display", lineHeight: Number(event.target.value) })}
            />
          </label>
          <div className="toggle-grid">
            <button
              type="button"
              className={socket.state.mirror ? "toggle active" : "toggle"}
              onClick={() => socket.send({ type: "set_display", mirror: !socket.state.mirror })}
            >
              镜像
            </button>
            <button
              type="button"
              className={socket.state.theme === "dark" ? "toggle active" : "toggle"}
              onClick={() => socket.send({ type: "set_display", theme: socket.state.theme === "dark" ? "light" : "dark" })}
            >
              {socket.state.theme === "dark" ? "黑底" : "白底"}
            </button>
          </div>
        </section>
      </aside>
    </main>
  );
};
