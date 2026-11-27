/**
 * Unit tests — speakable text (hands-free wave, 2026-11-27). Pure module:
 * the read-aloud queue depends on these cuts staying stable while text
 * streams in, so the streaming cases drive takeSpeakable delta by delta.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	MAX_SPEECH_CHARS,
	splitSentences,
	stripMarkdown,
	takeSpeakable,
	type SpeakCursor,
} from "../src/core/speakable.ts";

describe("stripMarkdown", () => {
	it("keeps prose, drops syntax", () => {
		const out = stripMarkdown(
			"## The past tense\n\n**Today** we use *was* and *were* — see [the table](https://x.test).",
		);
		assert.equal(out.replace(/\n+/g, "\n"), "The past tense\nToday we use was and were — see the table.");
	});

	it("drops images and fenced code", () => {
		const out = stripMarkdown(
			"Before.\n\n![diagram](x.png)\n\n```ts\nconst x = 1;\n```\n\nAfter.",
		);
		assert.equal(out.replace(/\n+/g, "\n"), "Before.\nAfter.");
	});

	it("drops an unclosed fence to the end", () => {
		assert.equal(stripMarkdown("Said.\n```\nnever closed").replace(/\n+/g, "\n"), "Said.");
	});

	it("reads a table as a comma list without the rule", () => {
		const out = stripMarkdown("| Person | Form |\n| --- | --- |\n| I | was |\n| we | were |");
		assert.equal(out.replace(/\n+/g, "\n"), "Person, Form\nI, was\nwe, were");
	});

	it("drops math instead of spelling it", () => {
		const out = stripMarkdown("The area is $\\pi r^2$ and that is all.");
		assert.equal(out, "The area is and that is all.");
	});
});

describe("splitSentences", () => {
	it("splits on sentence ends and newlines", () => {
		assert.deepEqual(splitSentences("One. Two! Three?\nFour"), ["One.", "Two!", "Three?", "Four"]);
	});

	it("does not split abbreviations or decimals", () => {
		assert.deepEqual(
			splitSentences("Use e.g. this form, not 3.14 units. Then stop."),
			["Use e.g. this form, not 3.14 units.", "Then stop."],
		);
	});

	it("splits an over-long sentence at a word boundary", () => {
		const long = `${"word ".repeat(300)}end.`;
		const pieces = splitSentences(long, 100);
		assert.ok(pieces.length > 1);
		for (const piece of pieces) assert.ok(piece.length <= 100, piece);
	});
});

describe("takeSpeakable", () => {
	it("emits each sentence once across deltas", () => {
		const cursor: SpeakCursor = { raw: 0, fence: false };
		const seen: string[] = [];
		const full = "First sentence. Second sentence! Third";
		for (let i = 1; i <= full.length; i++) {
			const next = takeSpeakable(full.slice(0, i), cursor);
			cursor.raw = next.cursor.raw;
			cursor.fence = next.cursor.fence;
			seen.push(...next.sentences);
		}
		assert.deepEqual(seen, ["First sentence.", "Second sentence!"]);
		const tail = takeSpeakable(full, cursor, true);
		assert.deepEqual(tail.sentences, ["Third"]);
	});

	it("holds text inside a fence and cuts after it closes", () => {
		const cursor: SpeakCursor = { raw: 0, fence: false };
		const step = (text: string) => {
			const next = takeSpeakable(text, cursor);
			cursor.raw = next.cursor.raw;
			cursor.fence = next.cursor.fence;
			return next.sentences;
		};
		assert.deepEqual(step("Say this."), []);
		assert.deepEqual(step("Say this.\n```js\nlet x = 1;\n"), ["Say this."]);
		assert.deepEqual(step("Say this.\n```js\nlet x = 1;\n```\nThen this.\n"), ["Then this."]);
	});

	it("keeps a partial sentence until it completes", () => {
		const cursor: SpeakCursor = { raw: 0, fence: false };
		const first = takeSpeakable("The cat sat", cursor);
		assert.deepEqual(first.sentences, []);
		cursor.raw = first.cursor.raw;
		const second = takeSpeakable("The cat sat on the mat. Next", cursor);
		assert.deepEqual(second.sentences, ["The cat sat on the mat."]);
	});
});

it("caps every sentence below the TTS route's limit", () => {
	const long = "a".repeat(1500);
	const [piece] = splitSentences(long);
	assert.ok(piece!.length <= MAX_SPEECH_CHARS);
});
