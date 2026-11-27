/**
 * SPOKEN COMMANDS (hands-free wave, 2026-11-27): the words that drive the
 * lesson without the mouse. Deliberately a closed vocabulary and a whole
 * utterance match — "next sentence, which uses the past tense" must never
 * skip the teacher's turn.
 */

import { normalizeSpoken } from "./voice-answer.ts";

export type VoiceCommand = "next" | "skip" | "stop" | "cancel" | "ready" | "submit";

const COMMANDS: Record<string, VoiceCommand> = {
	next: "next",
	"next one": "next",
	"next part": "next",
	"next question": "next",
	skip: "skip",
	"skip this": "skip",
	stop: "stop",
	"stop it": "stop",
	"stop talking": "stop",
	cancel: "cancel",
	"cancel that": "cancel",
	ready: "ready",
	"i'm ready": "ready",
	"im ready": "ready",
	"go on": "next",
	"move on": "next",
	submit: "submit",
	"submit it": "submit",
	"submit answer": "submit",
	"submit my answer": "submit",
	send: "submit",
	"send it": "submit",
	"send answer": "submit",
};

const FILLERS = new Set(["ok", "okay", "and", "so", "er", "um", "just", "now"]);

/**
 * A command is the WHOLE utterance, optionally behind one filler word
 * ("ok next", "and stop"). Anything longer is prose and belongs to the
 * answer path, not here.
 */
export function parseVoiceCommand(raw: string): VoiceCommand | null {
	const text = normalizeSpoken(raw);
	if (!text) return null;
	const direct = COMMANDS[text];
	if (direct) return direct;
	const words = text.split(" ");
	if (words.length === 2 && FILLERS.has(words[0]!)) return COMMANDS[words[1]!] ?? null;
	return null;
}

/** The command word a sentence is using, when it is using one — the echo
 *  guard's comparison. "next" in a spoken sentence makes a same-word final
 *  that arrives just before it suspicious. */
export function spokenCommandWord(text: string): string | null {
	for (const phrase of Object.keys(COMMANDS)) {
		if (phrase.includes(" ")) continue;
		if (new RegExp(`\\b${phrase}\\b`).test(normalizeSpoken(text))) return phrase;
	}
	return null;
}
