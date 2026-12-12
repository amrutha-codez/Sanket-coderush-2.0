const EN_UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
};

const EN_TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

const WORDS = new Map<string, number>(
  Object.entries({
    ...EN_UNITS,
    ...EN_TENS,
    ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
    sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
    // Hindi, romanised
    shunya: 0, ek: 1, do: 2, teen: 3, char: 4, chaar: 4, panch: 5, paanch: 5,
    che: 6, chhe: 6, chhah: 6, chheh: 6, saat: 7, aath: 8, nau: 9, das: 10,
    gyarah: 11, barah: 12, baarah: 12, terah: 13, chaudah: 14, pandrah: 15,
    solah: 16, satrah: 17, atharah: 18, unnis: 19, bees: 20, pachchis: 25,
    tees: 30, chalis: 40, chaalis: 40, pachas: 50,
    // Hindi, Devanagari
    // "तेन" is how Deepgram has transcribed a spoken "तीन" (3).
    "शून्य": 0, "एक": 1, "दो": 2, "तीन": 3, "तेन": 3, "चार": 4, "पांच": 5, "पाँच": 5,
    "छह": 6, "छः": 6, "छे": 6, "सात": 7, "आठ": 8, "नौ": 9, "दस": 10,
    "ग्यारह": 11, "बारह": 12, "तेरह": 13, "चौदह": 14, "पंद्रह": 15, "पन्द्रह": 15,
    "सोलह": 16, "सत्रह": 17, "अठारह": 18, "उन्नीस": 19, "बीस": 20, "पच्चीस": 25,
    "तीस": 30, "चालीस": 40, "पैंतालीस": 45, "पचास": 50, "साठ": 60,
  }),
);

function numberValue(token: string): string | undefined {
  if (/^\d+$/.test(token)) return token;
  const n = WORDS.get(token);
  return n === undefined ? undefined : String(n);
}

// Lowercase, strip punctuation and Devanagari nukta, convert number words to
// digits and join adjacent numbers into one ("one two six two seven" -> "12627",
// "twelve six twenty seven" -> "12627"). Tokens are separated by single spaces.
export function normalise(text: string): string {
  const tokens =
    text
      .normalize("NFC")
      .replace(/़/g, "")
      .toLowerCase()
      .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

  const out: string[] = [];
  let run = "";
  for (let i = 0; i < tokens.length; i++) {
    let value = numberValue(tokens[i]);
    const unit = EN_UNITS[tokens[i + 1]];
    if (tokens[i] in EN_TENS && unit > 0) {
      value = String(EN_TENS[tokens[i]] + unit);
      i++;
    }
    if (value === undefined) {
      if (run) out.push(run);
      run = "";
      out.push(tokens[i]);
    } else {
      run += value;
    }
  }
  if (run) out.push(run);
  return out.join(" ");
}

export function trainNumbers(text: string): string[] {
  return normalise(text)
    .split(" ")
    .filter((t) => /^\d{5}$/.test(t));
}

// The rules read English and Hindi (Latin and Devanagari script). Text in any
// other script (Telugu, Kannada, ...) is something only the model can read.
export function rulesCanRead(text: string): boolean {
  return !/[^\p{Script=Latin}\p{Script=Devanagari}\p{N}\p{P}\p{S}\p{Z}\p{M}]/u.test(text);
}
