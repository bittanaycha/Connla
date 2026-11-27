import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveCorrect, seededRandom, shuffleOptions, type PendingQuestion, type QuestionData } from "../src/core/index.ts";
import { answerSentences, questionSentences } from "../components/voice/use-voice-loop.ts";

/** A pending question as the dock sees it. */
function pending(input: unknown, tool = "quiz"): PendingQuestion {
	return { tool, toolCallId: "call-1", messageId: "m1", contentIndex: 0, key: "call-1", input } as PendingQuestion;
}

describe("the spoken question script", () => {
	it("reads the question, then the options in the dock's shuffled order", () => {
		const input = {
			question: "Which planet is **closest** to the sun?",
			options: [
				{ label: "Mercury", value: "mercury" },
				{ label: "Venus", value: "venus" },
				{ label: "Earth", value: "earth" },
			],
			multiSelect: false,
			correctAnswer: "mercury",
			explanation: "Mercury orbits nearest the sun.",
			type: "check",
			nodeId: "planets",
		};
		const lines = questionSentences(pending(input));
		assert.equal(lines[0], "Which planet is closest to the sun?");
		const ordered = shuffleOptions(input.options, seededRandom("call-1"));
		assert.deepEqual(
			lines.slice(1),
			ordered.map((option, index) => `Option ${"ABC"[index]}. ${option.label}`),
			"spoken letters follow the dock's display order",
		);
	});

	it("announces multi-select and keeps option letters even when the label carries one", () => {
		const lines = questionSentences(
			pending({
				question: "Select the noble gases.",
				options: [
					{ label: "A. Helium", value: "helium" },
					{ label: "Neon", value: "neon" },
				],
				multiSelect: true,
				correctAnswer: ["helium", "neon"],
				explanation: "Both are noble gases.",
				type: "check",
				nodeId: "gases",
			}),
		);
		assert.deepEqual(lines.slice(0, 2), ["Select the noble gases.", "Select all that apply."]);
		const ordered = shuffleOptions(
			[
				{ label: "A. Helium", value: "helium" },
				{ label: "Neon", value: "neon" },
			],
			seededRandom("call-1"),
		);
		assert.deepEqual(
			lines.slice(2),
			ordered.map((option, index) =>
				option.label === "Neon" ? `Option ${"AB"[index]}. Neon` : "A. Helium",
			),
		);
	});

	it("leaves a free-text question as prose only", () => {
		const lines = questionSentences(
			pending({ question: "Explain **why** the sky is blue." }, "ask_user_question"),
		);
		assert.deepEqual(lines, ["Explain why the sky is blue."]);
	});
});

describe("the spoken feedback", () => {
	const base = {
		id: "call-1",
		question: "Which planet is closest to the sun?",
		mode: "single-select" as const,
		createdAt: "2026-11-27T00:00:00.000Z",
	};

	it("names the correct quiz option, then reads the explanation", () => {
		const question = {
			...base,
			kind: "quiz" as const,
			questionType: "check" as const,
			options: [
				{ label: "Mercury", value: "mercury" },
				{ label: "Venus", value: "venus" },
			],
			correctIndices: [1],
			explanation: "Mercury orbits nearest the sun. It is also the smallest planet.",
		} as QuestionData;
		assert.deepEqual(answerSentences(question), [
			"The correct answer is Mercury.",
			"Mercury orbits nearest the sun.",
			"It is also the smallest planet.",
		]);
	});

	// The bug the Provence lesson shipped (owner, 2026-11-27): the reveal read
	// `options[index]` with a 1-based index, so it named the option AFTER the
	// correct one — "salt and gypsum" for a question whose answer was shells.
	it("reads the option at the 1-based display index, not the neighbouring slot", () => {
		const options = [
			{
				label: "Shells, coral and carbonate mud produced by marine organisms, piled up and compacted",
				value: "org",
			},
			{ label: "Sand and clay washed in by rivers and later cemented", value: "clastic" },
			{ label: "Salt and gypsum left behind when seawater evaporated", value: "evap" },
			{
				label: "Fine mud that hardened because it was buried and heated under a thick pile of later sediment",
				value: "heat",
			},
		];
		const toolCallId = "call_00_Nj6OfIrHT7HrY5jkH9TV9976";
		const ordered = shuffleOptions(options, seededRandom(toolCallId));
		const resolved = resolveCorrect("org", ordered);
		assert.deepEqual(resolved.indices, [ordered.findIndex((option) => option.value === "org") + 1]);
		const question = {
			...base,
			kind: "quiz" as const,
			questionType: "check" as const,
			options: ordered,
			correctIndices: resolved.indices,
			explanation: "Limestone forms from the shells and skeletons of marine life.",
		} as QuestionData;
		const [lead] = answerSentences(question);
		assert.match(lead!, /Shells, coral and carbonate mud/);
		assert.doesNotMatch(lead!, /Salt and gypsum/);
	});

	it("reads the committed solution for recall", () => {
		const question = {
			...base,
			kind: "explain" as const,
			mode: "text" as const,
			committedAnswer: "Because shorter wavelengths scatter more. **Rayleigh scattering** explains the blue.",
		} as QuestionData;
		assert.deepEqual(answerSentences(question), [
			"Because shorter wavelengths scatter more.",
			"Rayleigh scattering explains the blue.",
		]);
	});
});
