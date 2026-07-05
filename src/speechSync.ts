export type ScriptToken = {
  index: number;
  raw: string;
  normalized: string;
  start: number;
  end: number;
};

const tokenPattern = /[\p{Script=Han}]|[A-Za-z0-9]+(?:['-][A-Za-z0-9]+)?/gu;

export const normalizeToken = (value: string): string =>
  value
    .toLowerCase()
    .replace(/^[^\p{Letter}\p{Number}\p{Script=Han}]+|[^\p{Letter}\p{Number}\p{Script=Han}]+$/gu, "");

export const tokenizeScript = (text: string): ScriptToken[] => {
  const tokens: ScriptToken[] = [];
  for (const match of text.matchAll(tokenPattern)) {
    const raw = match[0];
    const normalized = normalizeToken(raw);
    if (!normalized) {
      continue;
    }

    tokens.push({
      index: tokens.length,
      raw,
      normalized,
      start: match.index ?? 0,
      end: (match.index ?? 0) + raw.length
    });
  }

  return tokens;
};

export const tokenizeSpeech = (text: string): string[] =>
  tokenizeScript(text)
    .map((token) => token.normalized)
    .filter(Boolean);

export type MatchResult = {
  tokenIndex: number;
  matchedCount: number;
  confidence: number;
};

export const findSpeechMatch = (
  scriptTokens: ScriptToken[],
  transcript: string,
  currentIndex: number
): MatchResult | null => {
  if (scriptTokens.length === 0) {
    return null;
  }

  const spoken = tokenizeSpeech(transcript).slice(-8);
  if (spoken.length === 0) {
    return null;
  }

  let best: MatchResult | null = null;
  const searchStart = Math.max(0, currentIndex - 120);
  const searchEnd = Math.min(scriptTokens.length, currentIndex + 260);

  for (let start = searchStart; start < searchEnd; start += 1) {
    let matched = 0;
    for (let offset = 0; offset < spoken.length && start + offset < scriptTokens.length; offset += 1) {
      if (scriptTokens[start + offset].normalized === spoken[offset]) {
        matched += 1;
      } else if (matched > 0) {
        break;
      }
    }

    if (matched === 0) {
      continue;
    }

    const distancePenalty = Math.abs(start - currentIndex) / Math.max(80, scriptTokens.length);
    const confidence = matched / spoken.length - distancePenalty;
    if (!best || confidence > best.confidence || (confidence === best.confidence && matched > best.matchedCount)) {
      best = {
        tokenIndex: Math.min(scriptTokens.length - 1, start + matched),
        matchedCount: matched,
        confidence
      };
    }
  }

  if (!best || best.confidence < 0.18) {
    return null;
  }

  return best;
};
