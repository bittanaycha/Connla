import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { interpretSpokenFinal } from "../src/core/voice-refine.ts";

const OPTIONS = [
	{ label: "Mercury", value: "mercury" },
	{ label: "Venus", value: "venus" },
	{ label: "Earth", value: "earth" },
];

describe("a spoken final", () => {
	it("takes a letter as the pick", () => {
		assert.deepEqual(interpretSpokenFinal("b", OPTIONS), { answer: [1] });
	});

	it("takes an option's words as the pick", () => {
		assert.deepEqual(interpretSpokenFinal("Earth", OPTIONS), { answer: [2] });
	});

	it("takes a bare number as the confidence", () => {
		assert.deepEqual(interpretSpokenFinal("seventy", OPTIONS), { confidence: 70 });
	});

	it("takes a marked percentage as the confidence", () => {
		assert.deepEqual(interpretSpokenFinal("about seventy percent", OPTIONS), { confidence: 70 });
	});

	it("carries a pick and a confidence said in one breath", () => {
		assert.deepEqual(interpretSpokenFinal("B, about seventy percent", OPTIONS), {
			answer: [1],
			confidence: 70,
		});
	});

	it("keeps 'I don't know' apart from a pick", () => {
		assert.deepEqual(interpretSpokenFinal("I don't know", OPTIONS), { dontKnow: true });
	});

	it("treats a sentence that names no option as thinking", () => {
		assert.deepEqual(interpretSpokenFinal("because the shells pile up in warm water", OPTIONS), {
			thinking: "because the shells pile up in warm water",
		});
	});

	// Thinking before, after, or alongside the pick — the owner's "I want to
	// add thinking before giving an answer" (2026-11-27).
	it("keeps the reasoning after a pick", () => {
		assert.deepEqual(
			interpretSpokenFinal("B, because the shells pile up in warm water", OPTIONS),
			{ answer: [1], thinking: "because the shells pile up in warm water" },
		);
	});

	it("keeps the reasoning after a pick and a number", () => {
		assert.deepEqual(
			interpretSpokenFinal("Earth, seventy percent, because it is closest to the sun", OPTIONS),
			{ answer: [2], confidence: 70, thinking: "because it is closest to the sun" },
		);
	});

	it("adds up picks in a multi-select", () => {
		assert.deepEqual(interpretSpokenFinal("a and c", OPTIONS, true), { answer: [0, 2] });
	});

	it("ignores noise", () => {
		assert.equal(interpretSpokenFinal("um", OPTIONS), null);
		assert.equal(interpretSpokenFinal("", OPTIONS), null);
	});

	// The Provence options carry commas; splitting on punctuation must not
	// break the label match.
	it("matches an option whose label contains commas", () => {
		const options = [
			{
				label: "Shells, coral and carbonate mud produced by marine organisms, piled up and compacted",
				value: "org",
			},
			{ label: "Salt and gypsum left behind when seawater evaporated", value: "evap" },
		];
		assert.deepEqual(
			interpretSpokenFinal(
				"Shells, coral and carbonate mud produced by marine organisms, piled up and compacted",
				options,
			),
			{ answer: [0] },
		);
		assert.deepEqual(
			interpretSpokenFinal("Salt and gypsum left behind when seawater evaporated", options),
			{ answer: [1] },
		);
	});

	it("finds an option named inside a sentence and keeps the rest as thinking", () => {
		assert.deepEqual(interpretSpokenFinal("I think the answer is Earth", OPTIONS), {
			answer: [2],
			thinking: "I think the answer is",
		});
	});
});
