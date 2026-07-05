export const normalizeRoomId = (value: string): string =>
  value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 12);

export const currentRoomFromUrl = (): string => {
  const url = new URL(window.location.href);
  return normalizeRoomId(url.searchParams.get("room") ?? "");
};

export const setRoomInUrl = (roomId: string): void => {
  const url = new URL(window.location.href);
  url.searchParams.set("room", roomId);
  window.history.replaceState(null, "", url);
};

export const displayUrl = (roomId: string): string =>
  `${window.location.origin}/display?room=${encodeURIComponent(roomId)}`;
