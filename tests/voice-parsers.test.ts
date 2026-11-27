/**
 * Unit tests — spoken answers and commands (hands-free wave,
 * 2026-11-27). The parsers sit between Deepgram finals and the dock, so
 * every case here is a real utterance shape: letters, ordinals, option
 * words, "I don't know", and the sentences that must NOT count.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	normalizeSpoken,
	parseSpokenAnswer,
	parseSpokenConfidence,
} from "../src/core/voice-answer.ts";
import { parseVoiceCommand, spokenCommandWord } from "../src/core/voice-commands.ts";

const OPTIONS = [
	{ label: "A", value: "Mercury" },
	{ label: "B", value: "Venus" },
	{ label: "C", value: "Earth" },
];

describe("parseSpokenAnswer", () => {
	it("reads letters", () => {
		assert.deepEqual(parseSpokenAnswer("B", OPTIONS), { kind: "select", indices: [1] });
		assert.deepEqual(parseSpokenAnswer("option c", OPTIONS), { kind: "select", indices: [2] });
		assert.deepEqual(parseSpokenAnswer("the letter a", OPTIONS), { kind: "select", indices: [0] });
	});

	it("reads ordinals", () => {
		assert.deepEqual(parseSpokenAnswer("the second one", OPTIONS), { kind: "select", indices: [1] });
		assert.deepEqual(parseSpokenAnswer("number three", OPTIONS), { kind: "select", indices: [2] });
		assert.deepEqual(parseSpokenAnswer("the last one", OPTIONS), { kind: "select", indices: [2] });
	});

	it("matches option words", () => {
		assert.deepEqual(parseSpokenAnswer("Venus", OPTIONS), { kind: "select", indices: [1] });
		assert.deepEqual(parseSpokenAnswer("I think it's the planet Earth", OPTIONS), { kind: "select", indices: [2] });
	});

	it("accepts several choices only when the dock does", () => {
		assert.deepEqual(parseSpokenAnswer("B and C", OPTIONS, true), { kind: "select", indices: [1, 2] });
		assert.equal(parseSpokenAnswer("B and C", OPTIONS, false), null);
	});

	it("knows 'I don't know'", () => {
		assert.deepEqual(parseSpokenAnswer("I don't know", OPTIONS), { kind: "dontknow" });
		assert.deepEqual(parseSpokenAnswer("dunno", OPTIONS), { kind: "dontknow" });
	});

	it("refuses everything else", () => {
		assert.equal(parseSpokenAnswer("next", OPTIONS), null);
		assert.equal(parseSpokenAnswer("D", OPTIONS), null);
		assert.equal(parseSpokenAnswer("", OPTIONS), null);
		assert.equal(parseSpokenAnswer("I don't know what that means", OPTIONS), null);
	});
});

describe("parseVoiceCommand", () => {
	it("reads the closed vocabulary whole", () => {
		assert.equal(parseVoiceCommand("next"), "next");
		assert.equal(parseVoiceCommand("Next."), "next");
		assert.equal(parseVoiceCommand("ok next"), "next");
		assert.equal(parseVoiceCommand("stop it"), "stop");
		assert.equal(parseVoiceCommand("cancel"), "cancel");
		assert.equal(parseVoiceCommand("ready"), "ready");
		assert.equal(parseVoiceCommand("I'm ready"), "ready");
	});

	it("reads submit and send as the send command", () => {
		assert.equal(parseVoiceCommand("submit"), "submit");
		assert.equal(parseVoiceCommand("Submit."), "submit");
		assert.equal(parseVoiceCommand("send it"), "submit");
		assert.equal(parseVoiceCommand("submit my answer"), "submit");
		assert.equal(parseVoiceCommand("send answer"), "submit");
	});

	it("does not fire on sentences that contain a command word", () => {
		assert.equal(parseVoiceCommand("the next sentence is about the past"), null);
		assert.equal(parseVoiceCommand("can you stop the recording"), null);
	});

	it("names the command word a sentence is using", () => {
		assert.equal(spokenCommandWord("Let's move to the next one."), "next");
		assert.equal(spokenCommandWord("Nothing to see here."), null);
	});
});

describe("parseSpokenConfidence", () => {
	it("reads a bare number as a percentage", () => {
		assert.equal(parseSpokenConfidence("seventy"), 70);
		assert.equal(parseSpokenConfidence("70"), 70);
		assert.equal(parseSpokenConfidence("about seventy five"), 75);
		assert.equal(parseSpokenConfidence("I'd say fifty"), 50);
		assert.equal(parseSpokenConfidence("half"), 50);
	});

	it("reads a marked percentage", () => {
		assert.equal(parseSpokenConfidence("about seventy percent"), 70);
		assert.equal(parseSpokenConfidence("eighty per cent"), 80);
		assert.equal(parseSpokenConfidence("seven out of ten"), 70);
		assert.equal(parseSpokenConfidence("80 out of 100"), 80);
	});

	it("refuses numbers that are not a confidence", () => {
		assert.equal(parseSpokenConfidence("the second one"), null);
		assert.equal(parseSpokenConfidence("D"), null);
		assert.equal(parseSpokenConfidence("because the shells pile up"), null);
		assert.equal(parseSpokenConfidence("one hundred and twenty"), null);
	});
});

it("normalizes apostrophes and punctuation", () => {
	assert.equal(normalizeSpoken("  I don’t know! "), "i don't know");
});
