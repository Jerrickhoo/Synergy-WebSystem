// Matches search: ranks people by how well they match what was typed, and
// says what matched so the card can highlight it.
//
// Every word typed must match somewhere (so "fintech pricing" finds people
// with both). A word can match a whole word (best), the start of one
// ("budg" finds "budgeting"), part of one, or, from four letters on, a word
// with a small typo ("fundrasing" finds "fundraising"). Where it matches
// counts too: a name outranks a tag, and a tag outranks the description.
// Letters are compared without case or accents ("cafe" finds "Café").

// [field, label, weight]. Labels name the field on the card.
const fields = [
  ["name", "name", 10],
  ["founderName", "founder", 8],
  ["offer", "offers", 6],
  ["need", "needs", 6],
  ["expertise", "expertise", 6],
  ["sector", "industry", 5],
  ["kind", "type", 4],
  ["goals", "goals", 2],
  ["summary", "description", 2],
];
const quality = { word: 1, prefix: 0.8, part: 0.5, typo: 0.4 };
const maxTerms = 8;

export const fold = (text) =>
  String(text ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
// Words with their original spelling, so a highlight shows what's written.
const wordsOf = (text) =>
  String(text ?? "").match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) || [];

export function searchTerms(query) {
  return [...new Set(fold(query).match(/[\p{L}\p{N}]+/gu) || [])].slice(
    0,
    maxTerms,
  );
}

// Optimal string alignment distance, giving up past `limit`.
function distance(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let before = null;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let cost = Math.min(
        previous[j] + 1,
        row[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (
        before &&
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      )
        cost = Math.min(cost, before[j - 2] + 1);
      row.push(cost);
      best = Math.min(best, cost);
    }
    if (best > limit) return limit + 1;
    before = previous;
    previous = row;
  }
  return previous[b.length];
}
const typoLimit = (term) => (term.length >= 8 ? 2 : term.length >= 4 ? 1 : 0);

// How `term` matches one word: the best kind, or null.
function matchWord(term, word) {
  if (word === term) return "word";
  // One letter would start nearly every word.
  if (term.length < 2) return null;
  if (word.startsWith(term)) return "prefix";
  if (term.length >= 3 && word.includes(term)) return "part";
  const limit = typoLimit(term);
  if (limit && distance(term, word, limit) <= limit) return "typo";
  return null;
}

// How well `person` matches `query`: null when a typed word matches
// nowhere; otherwise { score, fields, words } where `fields` names where
// the words matched (best first) and `words` are the words to highlight,
// as written.
export function searchPerson(person, query) {
  const terms = Array.isArray(query) ? query : searchTerms(query);
  if (!terms.length) return { score: 0, fields: [], words: [] };
  const texts = fields.map(([key, label, weight]) => {
    const value = person[key];
    const words = wordsOf(Array.isArray(value) ? value.join(" ") : value);
    return { label, weight, words: words.map((word) => [word, fold(word)]) };
  });
  let score = 0;
  const matchedFields = new Map();
  const highlight = new Set();
  for (const term of terms) {
    let best = 0;
    for (const { label, weight, words } of texts)
      for (const [written, folded] of words) {
        const kind = matchWord(term, folded);
        if (!kind) continue;
        const value = weight * quality[kind];
        highlight.add(written);
        matchedFields.set(
          label,
          Math.max(matchedFields.get(label) || 0, value),
        );
        best = Math.max(best, value);
      }
    if (!best) return null;
    score += best;
  }
  return {
    score: Math.round(score * 10) / 10,
    fields: [...matchedFields]
      .sort((a, b) => b[1] - a[1])
      .map(([label]) => label),
    words: [...highlight],
  };
}
