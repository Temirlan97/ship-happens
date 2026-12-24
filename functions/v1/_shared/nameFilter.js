// Server-side filter for leaderboard player names — a first line of
// defense, not a complete solution. The admin page's curation tools are the real
// backstop for anything that slips through this.

const MAX_LENGTH = 20;

// Small, deliberately conservative wordlist — obvious profanity/slurs
// only, matched as a lowercase substring. Extend here if something slips
// through, rather than reaching for an external moderation API for a
// hobby project's leaderboard.
const BLOCKED_SUBSTRINGS = [
  'fuck', 'shit', 'bitch', 'cunt', 'asshole', 'nigger', 'nigga', 'faggot',
  'retard', 'whore', 'slut', 'rape', 'nazi', 'hitler'
];

// URL / advertising patterns — someone using the name field to plug a
// site/handle rather than as a name.
const URL_LIKE = /https?:\/\/|www\.|\.(com|net|org|io|xyz|gg|tv|co)\b|@\w{2,}|t\.me\//i;

// What a name reads as once the usual disguises are undone: accents,
// look-alike letters and digits, and letters spaced out one by one.
const LOOKALIKES = {
  0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i', '|': 'i',
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ѕ: 's', к: 'k', т: 't', н: 'h', в: 'b', м: 'm',
  α: 'a', ε: 'e', ι: 'i', ο: 'o', υ: 'u', κ: 'k', ν: 'v', τ: 't'
};
function readsAs(name) {
  return [...name.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')].map((c) => LOOKALIKES[c] ?? c).join('')
    .replace(/(?<![\p{L}])(\p{L})[^\p{L}]+(?=\p{L}(?![\p{L}]))/gu, '$1');
}

export function filterName(raw) {
  if (typeof raw !== 'string') return { ok: false, reason: 'invalid' };

  // Strip everything invisible (control, zero-width and text-direction
  // characters), stacked accents that would spill over other rows, and
  // characters that only look like spaces.
  const cleaned = raw.slice(0, 500).normalize('NFKC')
    .replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\u115F\u1160\u3164\u2800]/gu, '')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .trim().replace(/\s+/g, ' ');

  if (cleaned.length === 0) return { ok: false, reason: 'empty' };
  if ([...cleaned].length > MAX_LENGTH) return { ok: false, reason: 'too_long' };

  const lower = cleaned.toLowerCase(), plain = readsAs(cleaned);
  if (BLOCKED_SUBSTRINGS.some((word) => lower.includes(word) || plain.includes(word))) {
    return { ok: false, reason: 'profanity' };
  }
  if (URL_LIKE.test(cleaned)) {
    return { ok: false, reason: 'url_or_handle' };
  }

  return { ok: true, cleaned };
}
