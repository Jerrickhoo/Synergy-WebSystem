const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Marks the words a Matches search found (person.search.words, see
// src/data/match-search.js) wherever they appear as whole words in `text`.
export default function Highlight({ text, words }) {
  if (text === undefined || text === null || text === "") return null;
  if (!words?.length) return text;
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}])(${[...words]
      .sort((a, b) => b.length - a.length)
      .map(escape)
      .join("|")})(?![\\p{L}\\p{N}])`,
    "giu",
  );
  // With one capture group, split puts each match at an odd index.
  return String(text)
    .split(pattern)
    .map((part, index) =>
      index % 2 ? (
        <mark key={index} className="search-hit">
          {part}
        </mark>
      ) : (
        part
      ),
    );
}
