import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ClientMessage, ClientRole, ServerMessage, TeleprompterState } from "./types";
import { fallbackState } from "./types";

type ConnectionStatus = "connecting" | "open" | "closed" | "error";

export type RoomSocket = {
  state: TeleprompterState;
  status: ConnectionStatus;
  controllerCount: number;
  displayCount: number;
  send: (message: ClientMessage) => void;
};

const clientIdKey = "public-teleprompter-client-id";

const getClientId = (): string => {
  const existing = window.localStorage.getItem(clientIdKey);
  if (existing) {
    return existing;
  }

  const next = crypto.randomUUID();
  window.localStorage.setItem(clientIdKey, next);
  return next;
};

const wsUrlFor = (roomId: string): string => {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws/${encodeURIComponent(roomId)}`;
};

export const useRoomSocket = (roomId: string, role: ClientRole): RoomSocket => {
  const [state, setState] = useState<TeleprompterState>(fallbackState);
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [controllerCount, setControllerCount] = useState(0);
  const [displayCount, setDisplayCount] = useState(0);
  const socketRef = useRef<WebSocket | null>(null);
  const queueRef = useRef<ClientMessage[]>([]);
  const reconnectRef = useRef<number | null>(null);
  const roomRef = useRef(roomId);
  roomRef.current = roomId;

  const send = useCallback((message: ClientMessage) => {
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
      return;
    }
    queueRef.current.push(message);
  }, []);

  useEffect(() => {
    let disposed = false;

    const connect = () => {
      if (disposed || !roomRef.current) {
        return;
      }

      setStatus("connecting");
      const socket = new WebSocket(wsUrlFor(roomRef.current));
      socketRef.current = socket;

      socket.addEventListener("open", () => {
        setStatus("open");
        socket.send(JSON.stringify({ type: "hello", role, clientId: getClientId() } satisfies ClientMessage));
        for (const queued of queueRef.current.splice(0)) {
          socket.send(JSON.stringify(queued));
        }
      });

      socket.addEventListener("message", (event) => {
        const message = JSON.parse(event.data as string) as ServerMessage;
        if (message.type === "state") {
          setState(message.state);
          setControllerCount(message.controllerCount);
          setDisplayCount(message.displayCount);
        }
        if (message.type === "presence") {
          setControllerCount(message.controllerCount);
          setDisplayCount(message.displayCount);
        }
      });

      socket.addEventListener("close", () => {
        if (disposed) {
          return;
        }
        setStatus("closed");
        reconnectRef.current = window.setTimeout(connect, 900);
      });

      socket.addEventListener("error", () => {
        setStatus("error");
      });
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectRef.current !== null) {
        window.clearTimeout(reconnectRef.current);
      }
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, [role, roomId]);

  return useMemo(
    () => ({ state, status, controllerCount, displayCount, send }),
    [state, status, controllerCount, displayCount, send]
  );
};
