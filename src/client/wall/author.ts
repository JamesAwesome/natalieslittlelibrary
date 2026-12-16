// Lower-case words that belong to the surname they precede: "du Maurier", "Le Guin".
const PARTICLES = new Set(["de", "del", "della", "di", "da", "du", "des", "der", "den", "van", "von", "la", "le", "el", "al", "bin", "ibn", "ter", "ten"]);
const SUFFIX = /(?:,\s*|\s+)(?:jr|sr|ii|iii|iv)\.?$/i;

/** Splits a display name into the part to sort by and the rest: "Ursula K. Le Guin" → Le Guin / Ursula K. */
export function authorKey(name: string): { surname: string; rest: string } {
  const clean = name.trim().replace(/\s+/g, " ").replace(SUFFIX, "");
  const comma = clean.indexOf(",");
  if (comma >= 0) return { surname: clean.slice(0, comma).trim(), rest: clean.slice(comma + 1).trim() };
  const words = clean.split(" ").filter(Boolean);
  if (words.length === 0) return { surname: "", rest: "" };
  // The first word is a given name even when it looks like a particle ("Van Morrison").
  let at = words.length - 1;
  while (at > 1 && PARTICLES.has(words[at - 1].toLowerCase())) at--;
  return { surname: words.slice(at).join(" "), rest: words.slice(0, at).join(" ") };
}
