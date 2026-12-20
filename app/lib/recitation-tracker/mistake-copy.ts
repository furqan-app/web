import type {
  ActiveMistake,
  MistakeClass,
  WordRef,
} from "@/app/lib/recitation-tracker/types";

const RULE_KEYS: Record<MistakeClass, string> = {
  wrong_word: "wrongWord",
  omitted_word: "omittedWord",
  added_word: "addedWord",
  skipped_passage: "skippedPassage",
  short_vowel: "shortVowel",
  consonant_h_ha: "consonantHHa",
  consonant_ain_hamza: "consonantAinHamza",
  consonant_sad_sin: "consonantSadSin",
  consonant_dad_dal: "consonantDadDal",
  consonant_ta_ta: "consonantTaTa",
  consonant_qaf_kaf: "consonantQafKaf",
  consonant_dhal_zay: "consonantDhalZay",
  consonant_tha_sin: "consonantThaSin",
  missing_shadda: "missingShadda",
  madd_natural: "maddNatural",
  madd_short: "maddShort",
  madd_long: "maddLong",
  tajweed_ghunna: "tajweedGhunna",
  tajweed_ikhfa: "tajweedIkhfa",
  tajweed_idgham: "tajweedIdgham",
  tajweed_qalqalah: "tajweedQalqalah",
  tajweed_tafkheem: "tajweedTafkheem",
  tajweed_shadda: "tajweedShadda",
};

export function mistakeRuleKey(
  mistake: Pick<ActiveMistake, "errorClass">,
): string {
  return RULE_KEYS[mistake.errorClass] ?? "wrongWord";
}

/** QDC word-by-word audio path for a Furqan word reference. */
export function wordAudioPath(
  ref: Pick<WordRef, "surah" | "ayah" | "word">,
): string {
  const pad = (n: number) => String(n).padStart(3, "0");
  return `wbw/${pad(ref.surah)}_${pad(ref.ayah)}_${pad(ref.word)}.mp3`;
}

export function compareMistakesByLocation(
  a: Pick<ActiveMistake, "ref">,
  b: Pick<ActiveMistake, "ref">,
): number {
  return (
    a.ref.surah - b.ref.surah ||
    a.ref.ayah - b.ref.ayah ||
    a.ref.word - b.ref.word
  );
}

const RULE_LABELS_EN: Record<string, string> = {
  wrongWord: "Word recall",
  omittedWord: "Omitted word",
  addedWord: "Added word",
  skippedPassage: "Skipped passage",
  shortVowel: "Short vowel",
  consonantHHa: "Letter h / ha",
  consonantAinHamza: "Letter ain / hamza",
  consonantSadSin: "Letter sad / sin",
  consonantDadDal: "Letter dad / dal",
  consonantTaTa: "Letter ta / ta",
  consonantQafKaf: "Letter qaf / kaf",
  consonantDhalZay: "Letter dhal / zay",
  consonantThaSin: "Letter tha / sin",
  missingShadda: "Missing shadda",
  maddNatural: "Natural madd",
  maddShort: "Madd is too short",
  maddLong: "Madd is too long",
  tajweedGhunna: "Ghunna",
  tajweedIkhfa: "Ikhfa",
  tajweedIdgham: "Idgham",
  tajweedQalqalah: "Qalqalah",
  tajweedTafkheem: "Tafkheem",
  tajweedShadda: "Shadda / gemination",
};

const RULE_DESCRIPTIONS_EN: Record<string, string> = {
  wrongWord: "The recited word did not match the expected word.",
  omittedWord: "A word was skipped while reciting.",
  addedWord: "An extra word was added.",
  skippedPassage: "Part of the passage was skipped.",
  shortVowel: "A short vowel was missing or changed.",
  consonantHHa: "The letter h / ha was unclear or mispronounced.",
  consonantAinHamza: "The letter ain or hamza was mispronounced.",
  consonantSadSin: "The letter sad or sin was confused.",
  consonantDadDal: "The letter dad or dal was confused.",
  consonantTaTa: "A letter ta was mispronounced.",
  consonantQafKaf: "The letter qaf or kaf was confused.",
  consonantDhalZay: "The letter dhal or zay was confused.",
  consonantThaSin: "The letter tha or sin was confused.",
  missingShadda: "The shadda (gemination) was not held clearly.",
  maddNatural: "The natural madd was missing or unclear.",
  maddShort: "The madd count was shorter than required.",
  maddLong: "The madd count was longer than required.",
  tajweedGhunna: "The ghunna (nasalisation) was not held for its full count.",
  tajweedIkhfa: "The ikhfa was not clear.",
  tajweedIdgham: "The idgham was not clear.",
  tajweedQalqalah: "The qalqalah bounce was missing or unclear.",
  tajweedTafkheem: "The tafkheem (heavy pronunciation) was not clear.",
  tajweedShadda: "The shadda / gemination was not clear.",
};

export function mistakeRuleLabelFallback(
  mistake: Pick<ActiveMistake, "errorClass">,
): string {
  return RULE_LABELS_EN[mistakeRuleKey(mistake)] ?? RULE_LABELS_EN.wrongWord;
}

export function mistakeRuleDescriptionFallback(
  mistake: Pick<ActiveMistake, "errorClass">,
): string {
  return (
    RULE_DESCRIPTIONS_EN[mistakeRuleKey(mistake)] ??
    RULE_DESCRIPTIONS_EN.wrongWord
  );
}

const VOWEL_NAMES_AR: Record<string, { nom: string; indef: string }> = {
  a: { nom: "الفتحة", indef: "فتحة" },
  i: { nom: "الكسرة", indef: "كسرة" },
  u: { nom: "الضمة", indef: "ضمة" },
  aa: { nom: "مد الألف", indef: "مد بالألف" },
  ii: { nom: "مد الياء", indef: "مد بالياء" },
  uu: { nom: "مد الواو", indef: "مد بالواو" },
};

const VOWEL_NAMES_EN: Record<string, string> = {
  a: "fatha",
  i: "kasra",
  u: "damma",
  aa: "alif madd",
  ii: "ya madd",
  uu: "waw madd",
};

const MADD_CLASS_AR: Record<string, string> = {
  fixed2: "المد الطبيعي",
  muttasil: "المد المتصل",
  lazim: "المد اللازم",
  free: "المد",
};

const MADD_CLASS_EN: Record<string, string> = {
  fixed2: "natural madd",
  muttasil: "connected madd",
  lazim: "mandatory madd",
  free: "madd",
};

function isCleanArabicLetter(letter: string | undefined): letter is string {
  if (!letter) return false;
  const trimmed = letter.trim();
  return /^[\u0621-\u064A]{1,2}$/.test(trimmed);
}

function formatArabicCount(count: number, accusative: boolean): string {
  if (count === 2) return accusative ? "حركتين" : "حركتان";
  const arabicDigits = String(count).replace(/\d/g, (d) =>
    String.fromCharCode(0x0660 + Number(d)),
  );
  return `${arabicDigits} حركات`;
}

/**
 * Formats an expressive, human-readable localized explanation of a recitation
 * mistake using any structured phonetic detail (`expectedUnit`, `heardUnit`,
 * `anchorLetter`, `maddClass`, `expectedCount`, `observedCount`). Never leaks
 * raw phonetic ASCII tokens (`a`, `i`, `uu`, etc.) or numeric IDs.
 */
export function formatExpressiveMistakeReason(
  mistake: Pick<ActiveMistake, "errorClass" | "detail">,
  locale: string,
  fallbackDescription: string,
): string {
  const isAr = locale.startsWith("ar");
  const detail = mistake.detail;
  if (!detail) return fallbackDescription;

  const anchor = isCleanArabicLetter(detail.anchorLetter)
    ? detail.anchorLetter.trim()
    : null;
  const expectedLetter = isCleanArabicLetter(detail.expectedUnit)
    ? detail.expectedUnit.trim()
    : null;
  const heardLetter = isCleanArabicLetter(detail.heardUnit)
    ? detail.heardUnit.trim()
    : null;

  // 1. Madd count mismatch (e.g. muttasil cut from 4 to 2 counts)
  if (
    (mistake.errorClass === "madd_short" ||
      mistake.errorClass === "madd_long") &&
    typeof detail.expectedCount === "number" &&
    typeof detail.observedCount === "number" &&
    detail.expectedCount !== detail.observedCount
  ) {
    if (isAr) {
      const maddName = MADD_CLASS_AR[detail.maddClass ?? ""] ?? "المد";
      const observedStr = formatArabicCount(detail.observedCount, true);
      const expectedStr = formatArabicCount(detail.expectedCount, false);
      return mistake.errorClass === "madd_short"
        ? `قُصِّر ${maddName} إلى ${observedStr}، والمطلوب ${expectedStr}.`
        : `أُطِيل ${maddName} إلى ${observedStr}، والمطلوب ${expectedStr}.`;
    }
    const maddName = MADD_CLASS_EN[detail.maddClass ?? ""] ?? "madd";
    return mistake.errorClass === "madd_short"
      ? `The ${maddName} was shortened to ${detail.observedCount} counts instead of ${detail.expectedCount}.`
      : `The ${maddName} was held for ${detail.observedCount} counts instead of ${detail.expectedCount}.`;
  }

  // 2. Short vowel substitution / deletion / insertion, plus short↔long (lahn jali, e.g. مَعْدُودَةً → مَعْدُودَاتٍ)
  if (
    mistake.errorClass === "short_vowel" ||
    detail.ruleKey === "short_to_long" ||
    detail.ruleKey === "long_to_short"
  ) {
    const expVAr = detail.expectedUnit
      ? VOWEL_NAMES_AR[detail.expectedUnit]
      : undefined;
    const hrdVAr = detail.heardUnit
      ? VOWEL_NAMES_AR[detail.heardUnit]
      : undefined;
    const expVEn = detail.expectedUnit
      ? VOWEL_NAMES_EN[detail.expectedUnit]
      : undefined;
    const hrdVEn = detail.heardUnit
      ? VOWEL_NAMES_EN[detail.heardUnit]
      : undefined;

    if (
      (detail.ruleKey === "vowel_sub" ||
        detail.ruleKey === "short_to_long" ||
        detail.ruleKey === "long_to_short") &&
      expVAr &&
      hrdVAr
    ) {
      if (isAr) {
        if (detail.ruleKey === "short_to_long") {
          return anchor
            ? `نُطِق ${hrdVAr.nom} بدلًا من ${expVAr.nom} على حرف «${anchor}».`
            : `نُطِق ${hrdVAr.nom} بدلًا من ${expVAr.nom}.`;
        }
        return anchor
          ? `نُطِقَت ${hrdVAr.nom} بدلًا من ${expVAr.nom} على حرف «${anchor}».`
          : `نُطِقَت ${hrdVAr.nom} بدلًا من ${expVAr.nom}.`;
      }
      return anchor
        ? `Pronounced ${hrdVEn} instead of ${expVEn} on «${anchor}».`
        : `Pronounced ${hrdVEn} instead of ${expVEn}.`;
    }

    if (detail.ruleKey === "vowel_del" && expVAr) {
      if (isAr) {
        const isLongVowel =
          detail.expectedUnit === "aa" ||
          detail.expectedUnit === "ii" ||
          detail.expectedUnit === "uu";
        const droppedVerb = isLongVowel ? "سقط" : "سقطت";
        return anchor
          ? `${droppedVerb} ${expVAr.nom} على حرف «${anchor}» أثناء النطق.`
          : `${droppedVerb} ${expVAr.nom} أثناء النطق.`;
      }
      return anchor
        ? `The ${expVEn} on «${anchor}» was dropped.`
        : `The ${expVEn} was dropped.`;
    }

    if (detail.ruleKey === "vowel_ins" && hrdVAr) {
      if (isAr) {
        return anchor
          ? `سُمِعت ${hrdVAr.indef} زائدة على حرف «${anchor}» الساكن.`
          : `سُمِعت ${hrdVAr.indef} زائدة على حرف ساكن.`;
      }
      return anchor
        ? `An extra ${hrdVEn} was heard on silent «${anchor}».`
        : `An extra ${hrdVEn} was heard on a silent letter.`;
    }
  }

  // 3. Consonant substitution / deletion
  if (detail.ruleKey === "cons_sub" && expectedLetter && heardLetter) {
    return isAr
      ? `نُطِق حرف «${heardLetter}» بدلًا من حرف «${expectedLetter}».`
      : `Pronounced «${heardLetter}» instead of «${expectedLetter}».`;
  }
  if (detail.ruleKey === "cons_del" && detail.expectedUnitRole === "tanwin") {
    return isAr
      ? "لم يُسمَع صوت التنوين بوضوح عند الوصل."
      : "The tanwin sound was not heard clearly while continuing.";
  }
  if (detail.ruleKey === "cons_del" && expectedLetter) {
    return isAr
      ? `لم يُسمَع حرف «${expectedLetter}» بوضوح في الكلمة.`
      : `The letter «${expectedLetter}» was not heard clearly.`;
  }

  // 4. Qalqalah / Ghunna / Shadda with specific anchor letter
  if (mistake.errorClass === "tajweed_qalqalah" && anchor) {
    return isAr
      ? `أظهر نبرة القلقلة على حرف «${anchor}» الساكن بوضوح.`
      : `Bring out the qalqalah bounce clearly on silent «${anchor}».`;
  }

  if (mistake.errorClass === "tajweed_ghunna" && anchor) {
    if (isAr) {
      if (anchor === "ن") return "أتمّ غنة النون المشددة بمقدار حركتين.";
      if (anchor === "م") return "أتمّ غنة الميم المشددة بمقدار حركتين.";
      return `أتمّ الغنة على حرف «${anchor}» بمقدار حركتين.`;
    }
    return `Hold the ghunna on «${anchor}» for two full counts.`;
  }

  if (mistake.errorClass === "missing_shadda" && anchor) {
    return isAr
      ? `شدِّد حرف «${anchor}» وأظهر تضعيفه بوضوح.`
      : `Hold the shadda (doubling) clearly on «${anchor}».`;
  }

  return fallbackDescription;
}
