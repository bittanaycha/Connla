"use client";

/**
 * VOICE'S HANDLES INTO THE QUESTION DOCK (hands-free wave, 2026-11-27):
 * the loop runs in Chat, where the transcript and the pending question
 * live, while the reveal and the answer form live further down the render
 * tree (DockOverlay owns `revealed`, QuestionDockForm owns the selection
 * and the submit path). These one-slot registries are the same pattern
 * the dictation targets use: whichever dock is mounted publishes, and the
 * loop reads at the instant a transcript lands. No context bridge and no
 * prop drilling through the dock's own tree, where the reveal is a
 * deliberate part of the teaching flow.
 */

export interface VoiceRevealTarget {
	/** Leave the reveal gate and show the check. */
	reveal(): void;
}

export interface VoiceAnswerTarget {
	/** Try a final transcript as an answer. True when the dock took it. */
	accept(text: string): boolean;
	/** Drop a running submit countdown (spoken "cancel" or Esc). */
	cancel(): void;
	/** True while a submit countdown is live. */
	counting(): boolean;
	/** Send now ("submit", "send") instead of waiting out the clock. */
	submit(): void;
}

let revealTarget: VoiceRevealTarget | null = null;
let answerTarget: VoiceAnswerTarget | null = null;

export function setVoiceRevealTarget(target: VoiceRevealTarget | null): void {
	revealTarget = target;
}

export function voiceRevealTarget(): VoiceRevealTarget | null {
	return revealTarget;
}

export function setVoiceAnswerTarget(target: VoiceAnswerTarget | null): void {
	answerTarget = target;
}

export function voiceAnswerTarget(): VoiceAnswerTarget | null {
	return answerTarget;
}
