export type ClientRole = "controller" | "display";

export type TeleprompterState = {
  text: string;
  speed: number;
  paused: boolean;
  progress: number;
  fontSize: number;
  lineHeight: number;
  mirror: boolean;
  theme: "dark" | "light";
  updatedAt: number;
  updatedBy: ClientRole | "system";
};

export type ClientMessage =
  | { type: "hello"; role: ClientRole; clientId: string }
  | { type: "update_text"; text: string; preserveProgress?: boolean }
  | { type: "set_speed"; speed: number }
  | { type: "set_paused"; paused: boolean }
  | { type: "jump_to_progress"; progress: number }
  | { type: "set_display"; fontSize?: number; lineHeight?: number; mirror?: boolean; theme?: "dark" | "light" }
  | { type: "display_progress"; progress: number }
  | { type: "get_state" };

export type ServerMessage =
  | { type: "state"; state: TeleprompterState; roomId: string; sentAt: number; controllerCount: number; displayCount: number }
  | { type: "presence"; controllerCount: number; displayCount: number; sentAt: number }
  | { type: "error"; message: string; sentAt: number };

export const defaultState = (): TeleprompterState => ({
  text:
    "欢迎使用公网远程提词器。\n\n在电脑控制台编辑这段文字，手机显示端会实时同步。\n\n你可以调节速度、暂停、跳转进度、改变字号，或者开启镜像模式。",
  speed: 1,
  paused: true,
  progress: 0,
  fontSize: 42,
  lineHeight: 1.55,
  mirror: true,
  theme: "dark",
  updatedAt: Date.now(),
  updatedBy: "system"
});

export const clamp = (value: number, min: number, max: number): number => {
  if (Number.isNaN(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
};
