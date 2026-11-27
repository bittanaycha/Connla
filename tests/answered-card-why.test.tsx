/**
 * The answered card's explanation (hands-free wave, 2026-11-27): the tutor
 * READS the "why" on a voice-mode reveal, so the panel starts open then —
 * heard text must be visible. Quiet mode keeps the tucked default.
 */

import React, { act } from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot } from "react-dom/client";
import { parseHTML } from "linkedom";
import { AnsweredCard } from "../components/answered-card.tsx";
import { useVoice, VoiceProvider } from "../components/voice/voice-provider.tsx";
import type { QuestionAnswerData } from "../src/core/index.ts";

const dom = parseHTML("<html><body></body></html>");
Object.assign(globalThis, {
	window: dom.window, document: dom.document, HTMLElement: dom.window.HTMLElement,
	IS_REACT_ACT_ENVIRONMENT: true,
});

const EXPLANATION = "Burial and heating turn the shells into limestone.";

const INPUT = {
	question: "How did the limestone of the Mesozoic form?",
	options: [
		{ label: "Shells and carbonate mud", value: "org" },
		{ label: "Salt and gypsum", value: "evap" },
	],
	correctAnswer: "org",
	explanation: EXPLANATION,
	type: "check",
	nodeId: "mesozoic",
};

const ANSWER = {
	kind: "quiz",
	questionType: "check",
	questionText: INPUT.question,
	options: [
		{ index: 1, label: "Shells and carbonate mud" },
		{ index: 2, label: "Salt and gypsum" },
	],
	answers: [{ label: "Shells and carbonate mud", value: "org", index: 1 }],
	correct: true,
	correctIndices: [1],
	explanation: EXPLANATION,
	answeredAt: "2026-11-27T12:00:00.000Z",
} as unknown as QuestionAnswerData;

/** The card mounts after the settings GET, the way a live reveal does. */
function Harness() {
	const { delta } = useVoice();
	return delta === undefined ? null : <AnsweredCard answer={ANSWER} input={INPUT} />;
}

async function render(enabled: boolean): Promise<{ host: HTMLElement; root: ReturnType<typeof createRoot> }> {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	const original = globalThis.fetch;
	globalThis.fetch = (async () =>
		new Response(JSON.stringify({ settings: { voice: { enabled } } }), { status: 200 })) as never;
	try {
		await act(async () => {
			root.render(
				<VoiceProvider>
					<Harness />
				</VoiceProvider>,
			);
		});
	} finally {
		globalThis.fetch = original;
	}
	return { host, root };
}

async function close(host: HTMLElement, root: ReturnType<typeof createRoot>): Promise<void> {
	await act(async () => root.unmount());
	host.remove();
}

test("voice mode shows the explanation the tutor reads", async () => {
	const { host, root } = await render(true);
	try {
		assert.match(host.textContent!, /Burial and heating turn the shells into limestone\./);
	} finally {
		await close(host, root);
	}
});

test("quiet mode keeps the explanation tucked behind Why", async () => {
	const { host, root } = await render(false);
	try {
		assert.doesNotMatch(host.textContent!, /Burial and heating turn the shells into limestone\./);
		assert.match(host.textContent!, /Why/);
	} finally {
		await close(host, root);
	}
});
