import { DurableObject } from "cloudflare:workers";
import { clamp, defaultState, type ClientMessage, type ClientRole, type ServerMessage, type TeleprompterState } from "./protocol";

export interface Env {
  ROOMS: DurableObjectNamespace<TeleprompterRoom>;
}

type Session = {
  socket: WebSocket;
  role: ClientRole;
  clientId: string;
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

export class TeleprompterRoom extends DurableObject<Env> {
  private sessions = new Map<WebSocket, Session>();
  private state: TeleprompterState = defaultState();
  private initialized: Promise<void>;
  private roomIdLabel = "ROOM";
  private lastProgressPersistAt = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.initialized = this.ctx.blockConcurrencyWhile(async () => {
      const stored = await this.ctx.storage.get<TeleprompterState>("state");
      if (stored) {
        this.state = stored;
      } else {
        await this.ctx.storage.put("state", this.state);
      }
    });
  }

  async fetch(request: Request): Promise<Response> {
    await this.initialized;
    this.roomIdLabel = this.parseRoomId(request);

    if (request.headers.get("Upgrade") !== "websocket") {
      return Response.json({ state: this.state }, { headers: corsHeaders });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    const provisional: Session = {
      socket: server,
      role: "display",
      clientId: crypto.randomUUID()
    };

    this.sessions.set(server, provisional);
    server.addEventListener("message", (event) => {
      void this.handleMessage(server, event.data);
    });
    server.addEventListener("close", () => this.closeSession(server));
    server.addEventListener("error", () => this.closeSession(server));

    this.sendState(server);
    this.broadcastPresence();

    return new Response(null, {
      status: 101,
      webSocket: client
    });
  }

  private async handleMessage(socket: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const session = this.sessions.get(socket);
    if (!session || typeof raw !== "string") {
      return;
    }

    let message: ClientMessage;
    try {
      message = JSON.parse(raw) as ClientMessage;
    } catch {
      this.send(socket, { type: "error", message: "Invalid JSON payload.", sentAt: Date.now() });
      return;
    }

    if (message.type === "hello") {
      session.role = message.role;
      session.clientId = message.clientId;
      this.sendState(socket);
      this.broadcastPresence();
      return;
    }

    if (message.type === "get_state") {
      this.sendState(socket);
      return;
    }

    const next = this.reduceState(message, session.role);
    if (!next) {
      return;
    }

    this.state = next;
    this.broadcastState();

    if (message.type === "display_progress") {
      const now = Date.now();
      if (now - this.lastProgressPersistAt > 2_000) {
        this.lastProgressPersistAt = now;
        this.ctx.waitUntil(this.ctx.storage.put("state", this.state));
      }
      return;
    }

    await this.ctx.storage.put("state", this.state);
  }

  private reduceState(message: ClientMessage, role: ClientRole): TeleprompterState | null {
    const updatedAt = Date.now();

    switch (message.type) {
      case "update_text":
        return {
          ...this.state,
          text: message.text.slice(0, 120_000),
          progress: message.preserveProgress ? this.state.progress : 0,
          updatedAt,
          updatedBy: role
        };
      case "set_speed":
        return {
          ...this.state,
          speed: clamp(message.speed, 0.2, 5),
          updatedAt,
          updatedBy: role
        };
      case "set_paused":
        return {
          ...this.state,
          paused: message.paused,
          updatedAt,
          updatedBy: role
        };
      case "jump_to_progress":
      case "display_progress":
        return {
          ...this.state,
          progress: clamp(message.progress, 0, 1),
          updatedAt,
          updatedBy: role
        };
      case "set_display":
        return {
          ...this.state,
          fontSize: message.fontSize === undefined ? this.state.fontSize : clamp(message.fontSize, 18, 96),
          lineHeight: message.lineHeight === undefined ? this.state.lineHeight : clamp(message.lineHeight, 1.1, 2.4),
          mirror: message.mirror === undefined ? this.state.mirror : message.mirror,
          theme: message.theme ?? this.state.theme,
          updatedAt,
          updatedBy: role
        };
      default:
        return null;
    }
  }

  private closeSession(socket: WebSocket): void {
    this.sessions.delete(socket);
    this.broadcastPresence();
  }

  private sendState(socket: WebSocket): void {
    this.send(socket, this.statePayload());
  }

  private broadcastState(): void {
    const payload = this.statePayload();
    for (const session of this.sessions.values()) {
      this.send(session.socket, payload);
    }
  }

  private broadcastPresence(): void {
    const payload: ServerMessage = {
      type: "presence",
      controllerCount: this.countRole("controller"),
      displayCount: this.countRole("display"),
      sentAt: Date.now()
    };

    for (const session of this.sessions.values()) {
      this.send(session.socket, payload);
    }
  }

  private statePayload(): ServerMessage {
    return {
      type: "state",
      state: this.state,
      roomId: this.roomIdLabel,
      sentAt: Date.now(),
      controllerCount: this.countRole("controller"),
      displayCount: this.countRole("display")
    };
  }

  private parseRoomId(request: Request): string {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/ws/")) {
      return decodeURIComponent(url.pathname.replace("/ws/", "")).toUpperCase();
    }
    if (url.pathname.startsWith("/api/room/")) {
      return decodeURIComponent(url.pathname.split("/").pop() ?? "ROOM").toUpperCase();
    }
    return this.roomIdLabel;
  }

  private countRole(role: ClientRole): number {
    let count = 0;
    for (const session of this.sessions.values()) {
      if (session.role === role) {
        count += 1;
      }
    }
    return count;
  }

  private send(socket: WebSocket, payload: ServerMessage): void {
    try {
      socket.send(JSON.stringify(payload));
    } catch {
      this.closeSession(socket);
    }
  }
}

const makeRoomCode = (): string => {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
};

const roomName = (roomId: string): string => `room:${roomId.toUpperCase()}`;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    if (url.pathname === "/api/room" && request.method === "POST") {
      const roomId = makeRoomCode();
      return Response.json({ roomId }, { headers: corsHeaders });
    }

    if (url.pathname.startsWith("/api/room/") && request.method === "GET") {
      const roomId = url.pathname.split("/").pop();
      if (!roomId) {
        return Response.json({ error: "Missing room id." }, { status: 400, headers: corsHeaders });
      }

      const stub = env.ROOMS.getByName(roomName(roomId));
      return stub.fetch(request);
    }

    if (url.pathname.startsWith("/ws/")) {
      const roomId = decodeURIComponent(url.pathname.replace("/ws/", "")).trim();
      if (!roomId) {
        return Response.json({ error: "Missing room id." }, { status: 400, headers: corsHeaders });
      }

      const stub = env.ROOMS.getByName(roomName(roomId));
      return stub.fetch(request);
    }

    return Response.json({ ok: true, service: "public-teleprompter-sync" }, { headers: corsHeaders });
  }
};
