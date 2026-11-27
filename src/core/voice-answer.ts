/**
 * SPOKEN ANSWERS (hands-free wave, 2026-11-27): turn what the mic heard
 * into a dock selection. Pure and deterministic — no model call sits
 * between the learner and their answer.
 *
 * The dock shows options in a shuffled order; the caller passes that
 * order, so indices here are display indices (what the learner sees and
 * hears). Letters and ordinals are explicit; option text is a word match;
 * "I don't know" is the dock's own row.
 */

export interface SpokenOption {
	label: string;
	value: string;
}

export type SpokenAnswer =
	| { kind: "select"; indices: number[] }
	| { kind: "dontknow" };

/** Where in the normalized transcript a choice was heard. The refinement
 *  window cuts that span out to decide what is left over (thinking). */
export interface SpokenMatch {
	kind: "select" | "dontknow";
	indices: number[];
	start: number;
	end: number;
}

/** Lowercase, apostrophes flattened, punctuation gone, spaces collapsed. */
export function normalizeSpoken(text: string): string {
	return text
		.toLowerCase()
		.replace(/[’‘]/g, "'")
		.replace(/[^a-z0-9'\s]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

const ORDINALS: Record<string, number | "last"> = {
	first: 0,
	second: 1,
	third: 2,
	fourth: 3,
	fifth: 4,
	sixth: 5,
	seventh: 6,
	eighth: 7,
	ninth: 8,
	tenth: 9,
	last: "last",
	final: "last",
};

const DONT_KNOW = new Set([
	"i dont know",
	"i don't know",
	"dont know",
	"don't know",
	"dunno",
	"no idea",
	"i have no idea",
	"not sure",
	"i am not sure",
	"i'm not sure",
]);

const CARDINALS: Record<string, number> = {
	one: 0,
	two: 1,
	three: 2,
	four: 3,
	five: 4,
	six: 5,
	seven: 6,
	eight: 7,
	nine: 8,
	ten: 9,
};

const LETTER_FORM = /^(?:option|letter|answer|the letter|the option)?\s*([a-z])\s*(?:please)?$/;
const ORDINAL_FORM = /^(?:the|number)?\s*(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|final)\s*(?:one|option|choice)?\s*(?:please)?$/;

/** One explicit choice: a letter ("b", "option b") or an ordinal
 *  ("the second one"). Null when the text is neither or the index is out
 *  of range. */
function explicitIndex(text: string, count: number): number | null {
	const trimmed = text.trim();
	const letter = LETTER_FORM.exec(trimmed);
	if (letter) {
		const index = letter[1]!.charCodeAt(0) - 97;
		return index >= 0 && index < count ? index : null;
	}
	const ordinal = ORDINAL_FORM.exec(trimmed);
	if (ordinal) {
		const value = ORDINALS[ordinal[1]!];
		const index = value === "last" ? count - 1 : value!;
		return index >= 0 && index < count ? index : null;
	}
	const cardinal = /^(?:number|option|choice)\s+(one|two|three|four|five|six|seven|eight|nine|ten)$/.exec(trimmed);
	if (cardinal) {
		const index = CARDINALS[cardinal[1]!]!;
		return index >= 0 && index < count ? index : null;
	}
	return null;
}

/** Every explicit choice in order ("b, d", "the first and the last"). */
function explicitList(text: string, count: number): number[] {
	const segments = text.split(/\s*(?:,|&|\band\b)\s*/).filter(Boolean);
	const indices: number[] = [];
	for (const segment of segments) {
		const index = explicitIndex(segment, count);
		if (index === null) return [];
		if (!indices.includes(index)) indices.push(index);
	}
	return segments.length > 1 ? indices : [];
}

/** The longest option whose label or value appears as a whole phrase in
 *  the transcript. Labels of one character are skipped (they collide with
 *  letters and articles). */
function textMatch(text: string, options: SpokenOption[]): { index: number; start: number; length: number } | null {
	let best: { index: number; start: number; length: number } | null = null;
	for (let index = 0; index < options.length; index++) {
		const option = options[index]!;
		for (const candidate of [option.label, option.value]) {
			const needle = normalizeSpoken(candidate);
			if (needle.length < 2) continue;
			const start = phraseAt(text, needle);
			if (start === null) continue;
			if (!best || needle.length > best.length) best = { index, start, length: needle.length };
		}
	}
	return best;
}

/** The first whole-word occurrence of `needle`, or null. */
function phraseAt(haystack: string, needle: string): number | null {
	let at = haystack.indexOf(needle);
	while (at !== -1) {
		const before = at === 0 ? " " : haystack[at - 1]!;
		const after = haystack[at + needle.length];
		if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after ?? " ")) return at;
		at = haystack.indexOf(needle, at + 1);
	}
	return null;
}

/**
 * Decide what the learner chose, with the span it was heard in. The span is
 * meaningless to the plain answer path and load-bearing for the refinement
 * window, which turns everything outside it into thinking.
 */
export function matchSpokenAnswer(
	raw: string,
	options: SpokenOption[],
	multiSelect = false,
): SpokenMatch | null {
	const text = normalizeSpoken(raw);
	if (!text || options.length === 0) return null;
	if (DONT_KNOW.has(text)) return { kind: "dontknow", indices: [], start: 0, end: text.length };

	// The whole utterance is a polite form around an explicit choice.
	const single = explicitIndex(text.replace(/\s+/g, " "), options.length);
	if (single !== null) return { kind: "select", indices: [single], start: 0, end: text.length };

	// Several explicit choices, but only where the dock accepts several.
	if (multiSelect) {
		const list = explicitList(text, options.length);
		if (list.length > 0) return { kind: "select", indices: list, start: 0, end: text.length };
	}

	const byText = textMatch(text, options);
	if (byText) {
		return { kind: "select", indices: [byText.index], start: byText.start, end: byText.start + byText.length };
	}

	return null;
}

/**
 * Decide what the learner chose. Null means "this is not a clear answer" —
 * the caller keeps listening rather than guessing.
 */
export function parseSpokenAnswer(
	raw: string,
	options: SpokenOption[],
	multiSelect = false,
): SpokenAnswer | null {
	const match = matchSpokenAnswer(raw, options, multiSelect);
	if (!match) return null;
	return match.kind === "dontknow" ? { kind: "dontknow" } : { kind: "select", indices: match.indices };
}

// ─── spoken confidence ─────────────────────────────────────────────────────

/** A confidence phrase inside a longer utterance. */
export interface SpokenConfidence {
	percent: number;
	start: number;
	end: number;
}

const CONFIDENCE_LEAD = new Set([
	"about", "around", "roughly", "maybe", "probably", "perhaps", "like", "i", "im", "i'm",
	"i'd", "i've", "i'll", "think", "guess", "id", "say", "call", "it", "at", "just", "well",
	"so", "um", "uh", "er",
	"and", "but", "yeah", "ok", "okay", "right", "pretty", "fairly", "very", "quite",
]);

const UNITS: Record<string, number> = {
	zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
	ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
	seventeen: 17, eighteen: 18, nineteen: 19,
};

const TENS: Record<string, number> = {
	twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

/** "seventy", "seventy five", "70", "half", "a hundred". */
function wordsToPercent(tokens: string[]): number | null {
	if (tokens.length === 0) return null;
	if (tokens.length === 1) {
		const only = tokens[0]!;
		if (/^\d{1,3}$/.test(only)) return Number(only);
		if (only === "half") return 50;
		if (only === "hundred") return 100;
		return UNITS[only] ?? TENS[only] ?? null;
	}
	if (tokens.length === 2) {
		const [a, b] = tokens as [string, string];
		if (a in TENS && b in UNITS && UNITS[b]! > 0 && UNITS[b]! < 10) return TENS[a]! + UNITS[b]!;
		if (b === "hundred" && (a === "one" || a === "a")) return 100;
	}
	return null;
}

function clampPercent(value: number | null): number | null {
	if (value === null || !Number.isFinite(value)) return null;
	if (value < 0 || value > 100) return null;
	return Math.round(value);
}

/** Marker words that make a number a confidence rather than a count. */
const PERCENT_MARKERS: { phrase: string; scale: number }[] = [
	{ phrase: "percent", scale: 1 },
	{ phrase: "per cent", scale: 1 },
	{ phrase: "out of ten", scale: 10 },
	{ phrase: "out of 10", scale: 10 },
	{ phrase: "out of a hundred", scale: 1 },
	{ phrase: "out of one hundred", scale: 1 },
	{ phrase: "out of 100", scale: 1 },
];

/** A percentage phrase inside a longer utterance ("B, about seventy
 *  percent"). Requires a marker — a bare "seventy" in the middle of a
 *  sentence is usually a date or a count. */
export function confidenceInText(text: string): SpokenConfidence | null {
	let best: SpokenConfidence | null = null;
	for (const marker of PERCENT_MARKERS) {
		const at = text.indexOf(marker.phrase);
		if (at === -1) continue;
		if (best && at >= best.start) continue;
		// Walk back over the number in front of the marker.
		const head = text.slice(0, at).trimEnd();
		const words = head.split(" ");
		const numberWords: string[] = [];
		for (let i = words.length - 1; i >= 0; i--) {
			const word = words[i]!;
			const numeric = /^\d{1,3}$/.test(word) || word === "half" || word === "hundred" ||
				word in UNITS || word in TENS;
			if (!numeric) break;
			numberWords.unshift(word);
			if (numberWords.length === 2) break;
		}
		if (numberWords.length === 0) continue;
		const value = wordsToPercent(numberWords);
		if (value === null) continue;
		const percent = clampPercent(value * marker.scale);
		if (percent === null) continue;
		const start = at - (numberWords.join(" ").length + 1);
		best = { percent, start, end: at + marker.phrase.length };
	}
	return best;
}

/** A whole utterance that is only a confidence ("seventy", "about 70"). */
export function parseSpokenConfidence(raw: string): number | null {
	const text = normalizeSpoken(raw);
	if (!text) return null;
	const inText = confidenceInText(text);
	if (inText) return inText.percent;
	const tokens = text.split(" ").filter((token) => !CONFIDENCE_LEAD.has(token));
	return clampPercent(wordsToPercent(tokens));
}
