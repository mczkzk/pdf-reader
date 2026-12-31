// Large numbers are where translations go wrong unnoticed: English counts in thousands, Japanese
// in ten thousands, and "100 million" came out as 1000万 (10 million) now and then, from the Mac's
// translation and from the AI alike. The sentence still reads well, so it is checked here.

const UNITS: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 };
const WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const WITH_UNIT = new RegExp(`(?<![\\w.,])(\\d[\\d,]*(?:\\.\\d+)?|${WORDS.join("|")})[ -](${Object.keys(UNITS).join("|")})\\b`, "gi");
// Smaller ones are not checked: they are rarely wrong, and often written otherwise ("twice").
const LONG = /(?<![\w.,])(?:\d{1,3}(?:,\d{3})+|\d{5,})(?![\w,]|\.\d)/g;

type Found = { text: string; value: number; at: number };

function withUnit(text: string): Found[] {
  return [...text.matchAll(WITH_UNIT)]
    .map((m) => {
      const word = WORDS.indexOf(m[1].toLowerCase());
      const count = word === -1 ? Number(m[1].replace(/,/g, "")) : word + 1;
      return { text: m[0], value: Math.round(count * UNITS[m[2].toLowerCase()]), at: m.index };
    })
    // In "10 to 20 million" the unit belongs to both numbers, and either may be written out.
    .filter(({ at }) => !/\d\s*(?:-|–|—|~|to|or|and)\s*$/i.test(text.slice(0, at)));
}

/** 250000000 → "2億5000万" */
function inJapanese(value: number): string {
  let rest = value;
  let written = "";
  for (const [size, unit] of [[1e12, "兆"], [1e8, "億"], [1e4, "万"]] as const) {
    if (rest >= size) written += `${Math.floor(rest / size)}${unit}`;
    rest %= size;
  }
  return written + (rest > 0 ? rest : "");
}

/**
 * Writes "100 million" as "1億" in an English sentence, so that the translation only has to copy
 * it. The Mac's translation got 23 of 24 test sentences right this way, and 20 without.
 */
export function withJapaneseNumbers(sentence: string): string {
  let written = "";
  let from = 0;
  for (const { text, value, at } of withUnit(sentence)) {
    written += sentence.slice(from, at) + inJapanese(value);
    from = at + text.length;
  }
  return written + sentence.slice(from);
}

const DIGITS = "一二三四五六七八九";
const SMALL: Record<string, number> = { 十: 10, 百: 100, 千: 1000 };
const LARGE: Record<string, number> = { 万: 1e4, 億: 1e8, 兆: 1e12 };

/** The numbers in a Japanese text, however they are written: 1億, 100百万, 二億, 100,000,000. */
function valuesIn(translation: string): number[] {
  const text = translation.normalize("NFKC").replace(/(\d),(?=\d{3})/g, "$1");
  const values = withUnit(text).map(({ value }) => value);
  for (const [number] of text.matchAll(/(?:\d+(?:\.\d+)?|[一二三四五六七八九十百千万億兆])+/g)) {
    let total = 0;
    let section = 0;
    let count: number | null = null;
    for (const [part] of number.matchAll(/\d+(?:\.\d+)?|./g)) {
      if (part in SMALL) {
        section += (count ?? 1) * SMALL[part];
        count = null;
      } else if (part in LARGE) {
        total += (section + (count ?? 0) || 1) * LARGE[part];
        section = 0;
        count = null;
      } else {
        count = DIGITS.includes(part) ? DIGITS.indexOf(part) + 1 : Number(part);
      }
    }
    values.push(total + section + (count ?? 0));
  }
  return values;
}

/** Whether every large number of the English sentence is in its translation, with the same value. */
export function numbersAgree(sentence: string, translation: string): boolean {
  const wanted = [
    ...withUnit(sentence).map(({ value }) => value),
    ...[...sentence.matchAll(LONG)]
      // "10,000 million" was taken with its unit above.
      .filter((m) => !/^[ -](?:thousand|million|billion|trillion)\b/i.test(sentence.slice(m.index + m[0].length)))
      .map(([text]) => Number(text.replace(/,/g, ""))),
  ];
  if (wanted.length === 0) return true;
  const found = valuesIn(translation);
  return wanted.every((value) => found.some((v) => Math.abs(v - value) <= value * 1e-6));
}
