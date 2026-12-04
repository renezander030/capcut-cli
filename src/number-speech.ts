const SMALL = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const ORDINAL: Record<string, string> = {
  one: "first",
  two: "second",
  three: "third",
  five: "fifth",
  eight: "eighth",
  nine: "ninth",
  twelve: "twelfth",
};

function integer(n: number): string {
  if (n < 20) return SMALL[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ` ${SMALL[n % 10]}` : "");
  for (const [unit, name] of [
    [1_000_000, "million"],
    [1_000, "thousand"],
    [100, "hundred"],
  ] as const) {
    if (n >= unit) return `${integer(Math.floor(n / unit))} ${name}${n % unit ? ` ${integer(n % unit)}` : ""}`;
  }
  return "";
}

/** Opt-in English speech only. Dates, identifiers and unsupported forms stay literal. */
export function normalizeEnglishNumbers(text: string): string {
  return text.replace(
    /(?<![\p{L}\p{N}_./:+-])\d+(?:,\d{3})*(?:\.\d+)?(?:st|nd|rd|th)?(?:\s*%)?(?![\p{L}\p{N}_/+-]|[.:]\d)/gu,
    (token, offset: number) => {
      const percent = /%$/.test(token);
      const raw = token.replace(/\s*%$/, "").replaceAll(",", "");
      const ordinal = /(?:st|nd|rd|th)$/.test(raw);
      const digits = raw.replace(/(?:st|nd|rd|th)$/, "");
      const [whole, fraction] = digits.split(".");
      const n = Number(whole);
      // Avoid partially reading a malformed grouping or a signed/date token.
      if (
        text[offset - 1] === "," ||
        (text[offset + token.length] === "," && /\d/.test(text[offset + token.length + 1] ?? ""))
      )
        return token;
      if (n >= 1_000_000_000 || (whole.length > 1 && whole.startsWith("0")) || (ordinal && fraction !== undefined))
        return token;
      let spoken = integer(n);
      if (ordinal)
        spoken = spoken.replace(
          /\w+$/,
          (word) => ORDINAL[word] ?? (word.endsWith("y") ? `${word.slice(0, -1)}ieth` : `${word}th`),
        );
      if (fraction !== undefined) spoken += ` point ${[...fraction].map((digit) => SMALL[Number(digit)]).join(" ")}`;
      return spoken + (percent ? " percent" : "");
    },
  );
}

const CHINESE_DIGITS = "零一二三四五六七八九";

function chineseGroup(n: number, omitLeadingOne: boolean): string {
  let result = "";
  let gap = false;
  for (const [unit, name] of [
    [1000, "千"],
    [100, "百"],
    [10, "十"],
    [1, ""],
  ] as const) {
    const digit = Math.floor(n / unit) % 10;
    if (!digit) {
      if (result) gap = true;
      continue;
    }
    if (gap) result += "零";
    if (!(omitLeadingOne && !result && unit === 10 && digit === 1)) result += CHINESE_DIGITS[digit];
    result += name;
    gap = false;
  }
  return result;
}

function chineseInteger(n: number): string {
  if (!n) return "零";
  if (n < 10000) return chineseGroup(n, true);
  const high = Math.floor(n / 10000);
  const low = n % 10000;
  return `${chineseGroup(high, true)}万${low ? (low < 1000 ? "零" : "") + chineseGroup(low, false) : ""}`;
}

/** Opt-in Mandarin cardinal readings. Ambiguous dates and identifiers stay literal. */
export function normalizeChineseNumbers(text: string): string {
  return text.replace(
    /(?<![A-Za-z\p{N}_.,/:+-])\d+(?:\.\d+)?(?:\s*%)?(?![A-Za-z\p{N}_/\-+]|[.,:]\d)/gu,
    (token, offset: number) => {
      if (
        text[offset - 1] === "," ||
        (text[offset + token.length] === "," && /\d/.test(text[offset + token.length + 1] ?? ""))
      )
        return token;
      const next = text[offset + token.length] ?? "";
      const previous = text[offset - 1] ?? "";
      const identifierLetter = (char: string) => /\p{L}/u.test(char) && !/\p{Script=Han}/u.test(char);
      if (identifierLetter(previous) || identifierLetter(next) || /[年月日号]/u.test(next)) return token;
      const percent = /%$/.test(token);
      const [whole, fraction] = token.replace(/\s*%$/, "").split(".");
      const n = Number(whole);
      if (n >= 100000000 || (whole.length > 1 && whole.startsWith("0"))) return token;
      const spoken =
        chineseInteger(n) +
        (fraction === undefined ? "" : `点${[...fraction].map((digit) => CHINESE_DIGITS[Number(digit)]).join("")}`);
      return (percent ? "百分之" : "") + spoken;
    },
  );
}

export function normalizeSpeech(text: string, language?: string): string {
  if (language === undefined) return text;
  if (language === "en") return normalizeEnglishNumbers(text);
  if (language === "zh") return normalizeChineseNumbers(text);
  throw new Error("--normalize-numbers supports only en or zh; omit it for other languages.");
}
