/**
 * SPOKEN REFINEMENTS (hands-free wave, 2026-11-27): one final transcript
 * can carry several things at once — a pick, a confidence, and reasoning.
 * The dock's reply window asks "what did that final add?" and this answers
 * it: a choice, a percentage, the learner's thinking, or nothing.
 *
 * The learner may think aloud BEFORE answering, after answering, or in the
 * same breath as both ("B, about seventy percent, because the shells pile
 * up in warm water"). Whatever the final says that is neither a choice nor
 * a number is the thinking — words the model will read and the learner can
 * edit before the answer sends.
 */

import {
	confidenceInText,
	matchSpokenAnswer,
	normalizeSpoken,
	parseSpokenConfidence,
	type SpokenOption,
} from "./voice-answer.ts";

export interface SpokenRefinement {
	/** Display indices the learner picked (0-based, the dock's own order). */
	answer?: number[];
	/** "I don't know" was said as the whole answer. */
	dontKnow?: boolean;
	/** A percentage 0–100; the dock snaps it to the confidence rail. */
	confidence?: number;
	/** Words that were neither a choice nor a confidence — their reasoning. */
	thinking?: string;
}

const FILLERS = new Set([
	"um", "uh", "er", "ah", "oh", "hmm", "mm", "mhm", "yeah", "ok", "okay", "right",
	"so", "and", "but", "well", "like", "just", "now", "then", "actually",
]);

function words(text: string): string[] {
	return text.trim().split(/\s+/).filter(Boolean);
}

function isFillerOnly(text: string): boolean {
	return text.split(" ").every((token) => FILLERS.has(token));
}

function hasChoice(out: SpokenRefinement): boolean {
	return out.answer !== undefined || out.dontKnow === true;
}

/**
 * Cut the words covering [start, end) of `normalizeSpoken(raw)` out of the
 * raw text, keeping its casing and punctuation. Walks both word lists in
 * step; normalization maps punctuation to spaces and never reorders words.
 */
function withoutSpan(raw: string, span: { start: number; end: number }): string {
	const norm = normalizeSpoken(raw);
	const kept: string[] = [];
	let at = 0;
	for (const word of words(raw)) {
		const flat = normalizeSpoken(word);
		if (!flat) continue;
		const start = at;
		at = start + flat.length + 1;
		if (!norm.startsWith(flat, start)) continue;
		const end = start + flat.length;
		if (start < span.end && end > span.start) continue;
		kept.push(word);
	}
	return kept.join(" ").trim();
}

/** Take the choice out of `text`; returns the words left over, or null when
 *  no choice was in it. Several picks in a multi-select add up. */
function cutChoice(
	out: SpokenRefinement,
	text: string,
	options: SpokenOption[],
	multiSelect: boolean,
): string | null {
	const match = matchSpokenAnswer(text, options, multiSelect);
	if (!match) return null;
	if (match.kind === "dontknow") {
		out.dontKnow = true;
		delete out.answer;
	} else if (out.dontKnow) {
		// "B" after "I don't know" replaces it, the way the dock's rows do.
		out.dontKnow = false;
		out.answer = match.indices;
	} else {
		const merged = new Set(multiSelect ? (out.answer ?? []) : []);
		for (const index of match.indices) merged.add(index);
		out.answer = [...merged];
	}
	return withoutSpan(text, match);
}

/**
 * What the learner's final added. Null when it added nothing: pure noise,
 * a filler ("um"), or an empty transcript. An unparseable sentence is not
 * null — it is thinking.
 */
export function interpretSpokenFinal(
	raw: string,
	options: SpokenOption[],
	multiSelect = false,
): SpokenRefinement | null {
	const text = normalizeSpoken(raw);
	if (!text || isFillerOnly(text)) return null;

	const out: SpokenRefinement = {};
	let rest = raw;

	// A marked percentage ("about seventy percent") is unambiguous anywhere.
	const confidence = confidenceInText(text);
	if (confidence) {
		out.confidence = confidence.percent;
		rest = withoutSpan(rest, confidence);
	}

	// The whole final first: option text can contain commas and "and", so a
	// sentence that names an option must match before anything is split.
	let leftover = cutChoice(out, rest, options, multiSelect);
	if (leftover === null) {
		const kept: string[] = [];
		for (const segment of rest.split(/\s*[,;.!?]\s*/)) {
			const flat = normalizeSpoken(segment);
			if (!flat || isFillerOnly(flat)) continue;
			const cut = cutChoice(out, segment, options, multiSelect);
			if (cut !== null) {
				if (cut.trim()) kept.push(cut.trim());
				continue;
			}
			// "Seventy" on its own sets the rail; a bare number inside a
			// longer sentence is usually a date or a count.
			if (!hasChoice(out) && out.confidence === undefined) {
				const bare = parseSpokenConfidence(segment);
				if (bare !== null && flat.split(" ").length <= 3) {
					out.confidence = bare;
					continue;
				}
			}
			kept.push(segment.trim());
		}
		rest = kept.join(", ");
	} else {
		rest = leftover;
	}

	const tail = normalizeSpoken(rest);
	const spoken = tail.split(" ").filter((token) => token && !FILLERS.has(token));
	const hasChannel = hasChoice(out) || out.confidence !== undefined;
	// With a choice or a number in hand, leftover words are reasoning only
	// when there is more than one of them ("because it is closest to the
	// sun"), never a stray unit or a breath. Without a channel, any content
	// word is the learner thinking out loud before they answer.
	if (hasChannel) {
		if (spoken.length >= 2) out.thinking = rest.trim();
	} else if (spoken.length >= 1) {
		out.thinking = rest.trim();
	}

	if (!hasChannel && !out.thinking) return null;
	return out;
}
