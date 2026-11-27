"use client";

/**
 * THE VOICE LOOP (hands-free wave, 2026-11-27): one hook in the lesson
 * surface that ties the three moving parts together.
 *
 *  1. PROSE IN, SPEECH OUT. Every assistant text part is cut at sentence
 *     boundaries as it streams (`takeSpeakable`) and enqueued once. A
 *     turn's tail flushes when the turn settles; a sentence is never read
 *     twice, however many deltas carry it.
 *  2. THE MIC HAS WINDOWS. It is open while the teacher is reading (for
 *     "next" / "skip" / "stop") and while a revealed question waits (for
 *     the answer or "cancel") — and closed otherwise, after a short hold
 *     so a pause between sentences does not tear the socket down.
 *  3. SPEECH IN, ACTIONS OUT. A final is a command when it parses as one;
 *     otherwise, outside speech, it goes to the dock's answer target.
 *
 * The teacher's own voice reaches the microphone through the speakers, so
 * the guard is behavioural: commands are whole short utterances only, and
 * a command that also appears in the sentence now playing is treated as
 * echo. Answers never barge in mid-sentence.
 *
 * The question script (question + options) is built here, from the same
 * shuffle the dock uses, so the spoken order is the visible order.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
	parseVoiceCommand,
	seededRandom,
	shuffleOptions,
	spokenCommandWord,
	splitSentences,
	stripMarkdown,
	takeSpeakable,
	toolQuestionKind,
	type DictationLanguage,
	type LhViewMessage,
	type PendingQuestion,
	type PronounceLanguage,
	type QuestionData,
	type QuizOption,
	type SpeakCursor,
	type VoiceEngine,
} from "@/src/core";
import { useDictationLanguage } from "@/components/dictation-preference";
import { useReadAloud, type ReadAloudState } from "@/components/voice/read-aloud";
import { useAmbientListener } from "@/components/voice/use-ambient-listener";
import { voiceAnswerTarget, voiceRevealTarget } from "@/components/voice/voice-target";

export interface VoiceLoop {
	/** Called when a gated check leaves the reveal gate. */
	questionRevealed(): void;
	/** Called after an answer is sent: reads the correct choice and the
	 *  explanation, so the learner never has to look up from the desk. */
	questionAnswered(question: QuestionData): void;
	/** Why the microphone is not listening (no key, denied permission). */
	micError: string | null;
}

interface VoiceLoopOptions {
	/** The voice-mode setting (read-aloud + listening together). */
	enabled: boolean;
	/** Engine preference: auto/local/cloud, resolved per clip. */
	engine: VoiceEngine;
	/** The teacher's voice language. */
	language: PronounceLanguage;
	/** The stored Kokoro voice (cloud ignores it). */
	voice: string | null;
	/** Chat status; "ready"/"error" flush the turn's tail. */
	status: string;
	messages: readonly LhViewMessage[];
	pending: PendingQuestion | null;
	requiresReveal: boolean;
	/** A manual dictation owns the mic — the ambient one stays closed. */
	dictationActive: boolean;
}

/** The sentence that introduces an unrevealed check. */
const REVEAL_PROMPT = "Say ready when you want the question.";

/** One option as a spoken line. Every option names its letter, because
 *  the learner answers by letter as readily as by the option's words; a
 *  label that already carries one ("A. Mercury") is read as-is. */
function spokenOption(option: QuizOption, index: number): string {
	const label = stripMarkdown(option.label?.trim() ?? "").trim();
	const value = stripMarkdown(option.value?.trim() ?? "").trim();
	if (/^[A-Z][).:]\s*/.test(label)) return stripMarkdown(label);
	const letter = String.fromCharCode(65 + index);
	const text = label || value;
	return text ? `Option ${letter}. ${text}` : `Option ${letter}.`;
}

/** The question, then its choices in the dock's own shuffled order. */
export function questionSentences(pending: PendingQuestion): string[] {
	const input = (pending.input ?? {}) as {
		question?: unknown;
		options?: unknown;
		multiSelect?: unknown;
	};
	const question = typeof input.question === "string" ? stripMarkdown(input.question).trim() : "";
	const out = question ? splitSentences(question) : [];
	const options = Array.isArray(input.options) ? (input.options as QuizOption[]) : [];
	if (options.length === 0) return out;
	if (input.multiSelect === true) out.push("Select all that apply.");
	const ordered = toolQuestionKind(pending.tool) === "quiz"
		? shuffleOptions(options, seededRandom(pending.toolCallId))
		: options;
	for (const [index, option] of ordered.entries()) {
		const line = spokenOption(option, index);
		if (line) out.push(line);
	}
	return out;
}

/** The answer's own feedback: quizzes name the correct option(s) and read
 *  the explanation; explain/recall read the committed solution. */
export function answerSentences(question: QuestionData): string[] {
	if (question.kind === "quiz" && question.correctIndices && question.correctIndices.length > 0) {
		// correctIndices are 1-based display positions (resolveCorrect keys by
		// option value, never by array position). Read the LABEL of the option
		// at that position, or the option that carries the 1-based `index`
		// snapshot the answered card renders.
		const options = question.options;
		const labels = question.correctIndices
			.map((index) => {
				const option = options.find((candidate) => (candidate as { index?: number }).index === index) ??
					options[index - 1];
				return stripMarkdown(option?.label ?? "").trim();
			})
			.filter(Boolean);
		if (labels.length === 0) return [];
		const lead = labels.length === 1
			? `The correct answer is ${labels[0]}.`
			: `The correct answers are ${labels.join("; ")}.`;
		const explanation = question.explanation ? stripMarkdown(question.explanation).trim() : "";
		return [lead, ...(explanation ? splitSentences(explanation) : [])];
	}
	const committed = question.committedAnswer ? stripMarkdown(question.committedAnswer).trim() : "";
	return committed ? splitSentences(committed) : [];
}

export function useVoiceLoop(options: VoiceLoopOptions): VoiceLoop {
	const { enabled, engine, voice, language, status, messages, pending, requiresReveal, dictationActive } =
		options;
	const [speech, setSpeech] = useState<ReadAloudState>({ speaking: false, current: null });
	const speechRef = useRef(speech);
	speechRef.current = speech;

	const { enqueue, stop } = useReadAloud({ language, engine, voice }, setSpeech, () => {});
	const enqueueRef = useRef(enqueue);
	const stopRef = useRef(stop);
	enqueueRef.current = enqueue;
	stopRef.current = stop;

	const pendingRef = useRef(pending);
	const enabledRef = useRef(enabled);
	pendingRef.current = pending;
	enabledRef.current = enabled;

	/** Per text part: how much of it has been turned into speech. */
	const cursors = useRef(new Map<string, SpeakCursor>());
	/** "next"/"skip"/"stop" silences the rest of the turn. */
	const suppressed = useRef(false);
	/** Questions already announced (reveal prompt / script). */
	const prompted = useRef(new Set<string>());
	const scripted = useRef(new Set<string>());

	// History is not read back: everything on screen at mount is already
	// heard. Cursors stay truthful while voice mode is off (the scan below
	// advances them without speaking), so switching it on mid-lesson does
	// not replay the turn already on screen.
	useEffect(() => {
		for (const message of messages) {
			if (message.role !== "assistant") continue;
			message.parts.forEach((part, index) => {
				if (part.type !== "text") return;
				cursors.current.set(`${message.id}:${index}`, { raw: (part.text ?? "").length, fence: false });
			});
		}
		const open = pendingRef.current;
		if (open) {
			scripted.current.add(open.key);
			prompted.current.add(open.key);
		}
	}, []);

	// "next"/"skip"/"stop" silences the REST of a turn. Released when that
	// turn settles, and also when the next turn begins — otherwise a skip
	// during a settled turn's read-aloud would swallow the whole next turn.
	const previousStatus = useRef(status);
	useEffect(() => {
		const settled = (value: string) => value === "ready" || value === "error";
		if (settled(status) || settled(previousStatus.current)) suppressed.current = false;
		previousStatus.current = status;
	}, [status]);

	// Streamed prose → sentences. The cursor is the whole dedupe: a part can
	// arrive in fifty deltas and still speak each sentence once.
	useEffect(() => {
		const active = enabled;
		const flush = status === "ready" || status === "error";
		for (const message of messages) {
			if (message.role !== "assistant") continue;
			for (let index = 0; index < message.parts.length; index++) {
				const part = message.parts[index];
				if (!part || part.type !== "text") continue;
				const text = part.text ?? "";
				const key = `${message.id}:${index}`;
				const cursor = cursors.current.get(key) ?? { raw: 0, fence: false };
				if (!active || suppressed.current) {
					cursors.current.set(key, { raw: text.length, fence: false });
					continue;
				}
				const taken = takeSpeakable(text, cursor, flush);
				cursors.current.set(key, taken.cursor);
				if (taken.sentences.length > 0) enqueue(taken.sentences);
			}
		}
	}, [messages, status, enabled, enqueue]);

	// The question itself: a gated check waits for "ready"; everything else
	// is read as soon as it is pending.
	useEffect(() => {
		if (!enabled || !pending) return;
		if (requiresReveal) {
			if (prompted.current.has(pending.key)) return;
			prompted.current.add(pending.key);
			enqueueRef.current([REVEAL_PROMPT]);
			return;
		}
		if (scripted.current.has(pending.key)) return;
		scripted.current.add(pending.key);
		enqueueRef.current(questionSentences(pending));
	}, [enabled, pending, requiresReveal]);

	const questionRevealed = useCallback(() => {
		const question = pendingRef.current;
		if (!question || !enabledRef.current) return;
		if (scripted.current.has(question.key)) return;
		scripted.current.add(question.key);
		enqueueRef.current(questionSentences(question));
	}, []);

	const questionAnswered = useCallback((question: QuestionData) => {
		if (!enabledRef.current) return;
		enqueueRef.current(answerSentences(question));
	}, []);

	// Leaving voice mode silences the queue at once.
	useEffect(() => {
		if (!enabled) stop();
	}, [enabled, stop]);

	// The microphone window. The 1.5s hold covers the fetch gap between
	// sentences and the frame between the last sentence and the dock.
	const [micOpen, setMicOpen] = useState(false);
	const micWanted = enabled && !dictationActive && (speech.speaking || pending !== null);
	useEffect(() => {
		if (micWanted) {
			setMicOpen(true);
			return;
		}
		const timer = setTimeout(() => setMicOpen(false), 1500);
		return () => clearTimeout(timer);
	}, [micWanted]);

	const dictationPreference = useDictationLanguage();
	const sttLanguage: DictationLanguage = dictationPreference.language ?? "en";

	const handleFinal = useCallback((text: string) => {
		const command = parseVoiceCommand(text);
		if (command) {
			if (speechRef.current.speaking) {
				if (command !== "next" && command !== "skip" && command !== "stop") return;
				// The teacher just said it: this is the speakers, not the learner.
				if (spokenCommandWord(speechRef.current.current ?? "")) return;
				stopRef.current();
				suppressed.current = true;
				return;
			}
			if (command === "cancel") {
				voiceAnswerTarget()?.cancel();
				return;
			}
			if (command === "submit") {
				voiceAnswerTarget()?.submit();
				return;
			}
			if (command === "ready") voiceRevealTarget()?.reveal();
			return;
		}
		if (speechRef.current.speaking) return; // no answer barge-in
		voiceAnswerTarget()?.accept(text);
	}, []);

	const ambient = useAmbientListener({
		language: sttLanguage,
		enabled: micOpen,
		onFinal: handleFinal,
	});

	// Esc: silence first, then drop a countdown. Claimed in the capture
	// phase only when it acts, so the chat's abort chain does not open a
	// confirm on the same keystroke. An open modal keeps its own Esc.
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.metaKey || event.ctrlKey || event.altKey) return;
			if (!enabledRef.current) return;
			if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
			if (speechRef.current.speaking) {
				event.preventDefault();
				event.stopPropagation();
				stopRef.current();
				suppressed.current = true;
				return;
			}
			const target = voiceAnswerTarget();
			if (target?.counting()) {
				event.preventDefault();
				event.stopPropagation();
				target.cancel();
			}
		};
		document.addEventListener("keydown", onKeyDown, true);
		return () => document.removeEventListener("keydown", onKeyDown, true);
	}, []);

	return { questionRevealed, questionAnswered, micError: ambient.error };
}
