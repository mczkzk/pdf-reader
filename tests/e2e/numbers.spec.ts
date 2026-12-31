import { expect, test } from "@playwright/test";

import { numbersAgree, withJapaneseNumbers } from "../../src/lib/ai/numbers";

test("large numbers are written the Japanese way, and nothing else is touched", () => {
  const written: [string, string][] = [
    ["Assume 100 million users and 2.5 billion requests.", "Assume 1億 users and 25億 requests."],
    ["The limit is 250 million rows.", "The limit is 2億5000万 rows."],
    ["It has 1.5 million customers and 20 thousand jobs.", "It has 150万 customers and 2万 jobs."],
    ["Two billion people and a 5-million-dollar bill.", "20億 people and a 500万-dollar bill."],
    // The unit belongs to both numbers here, so writing out one would change the other.
    ["Between 10 and 20 million, or 5-10 million, or 3 to 4 billion.", "Between 10 and 20 million, or 5-10 million, or 3 to 4 billion."],
    ["Half a million users, 334,000 per second, in 2026.", "Half a million users, 334,000 per second, in 2026."],
  ];
  for (const [english, japanese] of written) expect(withJapaneseNumbers(english)).toBe(japanese);
});

test("a large number with another value in the translation is noticed, however it is written", () => {
  const right: [string, string][] = [
    ["100 million users", "1億人のユーザー"],
    ["100 million users", "100百万のユーザー"],
    ["100 million users", "一億人のユーザー"],
    ["100 million users", "100,000,000人のユーザー"],
    ["100 million users", "100 million のユーザー"],
    ["one million users", "百万人のユーザー"],
    ["250 million rows", "2億5,000万行"],
    ["1.5 billion rows", "15億行"],
    ["334,000 updates", "33万4000回の更新"],
    ["12,000 updates", "1万2千回の更新"],
    ["from 1 million to 100 million", "100万から1億"],
    // Small numbers and years are not checked: they are often written otherwise.
    ["twice in 10 years, in 2026", "十年で二度"],
  ];
  for (const [english, japanese] of right) expect(numbersAgree(english, japanese), `${english} / ${japanese}`).toBe(true);

  const wrong: [string, string][] = [
    ["100 million users", "1000万人のユーザー"],
    ["500 million photos", "50億枚の写真"],
    ["from 1 million to 100 million", "100万件から1000万件"],
    ["334,000 updates", "33,400回の更新"],
    ["one million users", "多くのユーザー"],
  ];
  for (const [english, japanese] of wrong) expect(numbersAgree(english, japanese), `${english} / ${japanese}`).toBe(false);
});
