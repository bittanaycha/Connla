/**
 * The dock's voice path, end to end under synthetic DOM (hands-free wave,
 * 2026-11-27): a letter picks, a number moves the confidence rail, a
 * sentence becomes thinking, and nothing sends until the reply window
 * ends or "submit" is said.
 */

import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { QuestionDock } from "../components/question-dock.tsx";
import { voiceAnswerTarget } from "../components/voice/voice-target.ts";
import { seededRandom, shuffleOptions } from "../src/core/index.ts";
import type { QuizToolInput } from "../src/core/question-core.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, {
	window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement,
	IS_REACT_ACT_ENVIRONMENT: true,
});

const OPTIONS = [
	{ label: "Shells, coral and carbonate mud", value: "org" },
	{ label: "Sand and clay washed in by rivers", value: "clastic" },
	{ label: "Salt and gypsum from evaporation", value: "evap" },
];

const TOOL_CALL_ID = "call_00_Nj6OfIrHT7HrY5jkH9TV9976";

const INPUT: QuizToolInput = {
	question: "How did the limestone of the Mesozoic form?",
	options: OPTIONS,
	multiSelect: false,
	correctAnswer: "org",
	explanation: "Burial and heating turn the shells into limestone.",
	type: "check",
	nodeId: "mesozoic",
} as QuizToolInput;

test("spoken pick, confidence, and thinking refine one answer, then submit", async () => {
	const host = document.createElement("div"); document.body.append(host);
	const root = createRoot(host);
	// Collected, not assigned to a `let`: TypeScript narrows an object or a
	// variable that only the submit callback writes, and reads it back as
	// `never`.
	const sent: { answers?: { value: string }[]; thinking?: string; confidence?: number }[] = [];
	try {
		await act(async () => root.render(<QuestionDock
			toolName="quiz" toolCallId={TOOL_CALL_ID} input={INPUT}
			expanded onExpand={() => {}} onSubmit={(answer) => { sent.push(answer); }}
			dictationClaim={false} voiceMode />));
		const target = voiceAnswerTarget();
		assert.ok(target, "the dock registers a voice target in voice mode");

		// A letter alone picks; the window opens but nothing sends.
		await act(async () => { target!.accept("b"); });
		assert.equal(sent.length, 0, "a pick alone must not send");
		const ordered = shuffleOptions(OPTIONS, seededRandom(TOOL_CALL_ID));
		const checked = host.querySelector('[role="radio"][aria-checked="true"]');
		assert.ok(checked, "the pick is ticked");
		assert.match(checked!.textContent!, new RegExp(ordered[1]!.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
		assert.match(host.textContent!, /sending in \d+s/, "the reply window is visible");

		// A number moves the confidence rail.
		await act(async () => { target!.accept("about seventy percent"); });
		assert.equal(host.querySelector('[data-testid="confidence-value"]')!.textContent?.trim(), "70%");

		// A sentence becomes the learner's thinking.
		await act(async () => { target!.accept("because the shells pile up in warm water"); });
		assert.equal(
			host.querySelector('[data-testid="thinking-field"] [data-file-path-input]')!.textContent,
			"because the shells pile up in warm water",
		);

		// "submit" sends at once instead of waiting out the window.
		await act(async () => { target!.submit(); });
		const answer = sent[0]!;
		assert.deepEqual(answer.answers?.map((a) => a.value), [ordered[1]!.value]);
		assert.equal(answer.thinking, "because the shells pile up in warm water");
		assert.equal(answer.confidence, 70);
	} finally { await act(async () => root.unmount()); host.remove(); }
});

test("thinking before an answer is kept and the window opens on the pick", async () => {
	const host = document.createElement("div"); document.body.append(host);
	const root = createRoot(host);
	try {
		await act(async () => root.render(<QuestionDock
			toolName="quiz" toolCallId={TOOL_CALL_ID} input={INPUT}
			expanded onExpand={() => {}} onSubmit={() => {}} dictationClaim={false} voiceMode />));
		const target = voiceAnswerTarget()!;
		// Words on their own are thinking, and do not open a send window.
		await act(async () => { target.accept("because the shells pile up"); });
		assert.equal(
			host.querySelector('[data-testid="thinking-field"] [data-file-path-input]')!.textContent,
			"because the shells pile up",
		);
		assert.equal(host.querySelector('[role="radio"][aria-checked="true"]'), null, "no pick yet");
		assert.doesNotMatch(host.textContent!, /sending in/, "no window until something is picked");

		// The same breath can carry reasoning and the pick, in that order.
		await act(async () => { target.accept("I think it is Sand and clay washed in by rivers"); });
		assert.match(
			host.querySelector('[data-testid="thinking-field"] [data-file-path-input]')!.textContent!,
			/^because the shells pile up I think it is$/,
			"the words around the named option append to the thinking",
		);
		await act(async () => { target.accept("option a"); });
		assert.ok(host.querySelector('[role="radio"][aria-checked="true"]'));
		assert.match(host.textContent!, /sending in/);
	} finally { await act(async () => root.unmount()); host.remove(); }
});
