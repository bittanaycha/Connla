import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PRONOUNCE_LANGUAGES } from "../src/core/pronounce.ts";
import {
	KOKORO_LANGUAGES,
	KOKORO_VOICES,
	defaultKokoroVoice,
	effectiveKokoroVoice,
	isKokoroVoice,
	resolveVoiceEngine,
	voiceChoiceId,
	voiceChoices,
	voiceSettingsFor,
} from "../src/core/voice-catalog.ts";

describe("teacher voice catalog", () => {
	it("covers only real Kokoro voices and the languages it can speak", () => {
		assert.equal(KOKORO_VOICES.length, 16);
		for (const voice of KOKORO_VOICES) {
			assert.ok(isKokoroVoice(voice.id), voice.id);
			assert.ok(PRONOUNCE_LANGUAGES.includes(voice.language), voice.language);
		}
		assert.deepEqual([...KOKORO_LANGUAGES].sort(), ["en", "es", "fr", "it", "ja", "pt", "zh"]);
		assert.equal(isKokoroVoice("af_nobody"), false);
	});

	it("resolves auto to local where Kokoro speaks, cloud otherwise", () => {
		assert.equal(resolveVoiceEngine({ engine: "auto", language: "en" }), "local");
		assert.equal(resolveVoiceEngine({ engine: "auto", language: "cy" }), "cloud");
		assert.equal(resolveVoiceEngine({ engine: "local", language: "fr" }), "local");
		assert.equal(resolveVoiceEngine({ engine: "local", language: "gd" }), "cloud");
		assert.equal(resolveVoiceEngine({ engine: "cloud", language: "en" }), "cloud");
	});

	it("keeps a stored voice only in its own language", () => {
		assert.equal(effectiveKokoroVoice({ language: "en", voice: "bf_emma" }), "bf_emma");
		assert.equal(effectiveKokoroVoice({ language: "en", voice: "ff_siwis" }), "bf_emma");
		assert.equal(effectiveKokoroVoice({ language: "fr", voice: "ff_siwis" }), "ff_siwis");
		assert.equal(effectiveKokoroVoice({ language: "fr" }), defaultKokoroVoice("fr"));
		assert.equal(effectiveKokoroVoice({ language: "cy" }), null);
	});

	it("offers local and cloud choices that round-trip", () => {
		const choices = voiceChoices();
		assert.equal(new Set(choices.map((choice) => choice.id)).size, choices.length);
		assert.equal(choices.filter((choice) => choice.engine === "local").length, KOKORO_VOICES.length);
		assert.deepEqual(
			choices.filter((choice) => choice.engine === "cloud").map((choice) => choice.language),
			[...PRONOUNCE_LANGUAGES],
		);
		for (const choice of choices) {
			const settings = voiceSettingsFor(choice.id);
			assert.ok(settings, choice.id);
			assert.equal(voiceChoiceId(settings), choice.id);
			assert.equal(settings.language, choice.language);
			if (choice.engine === "local") assert.equal(settings.voice, choice.voice);
		}
	});

	it("picks the stored voice's choice, and rejects unknown ids", () => {
		assert.equal(voiceChoiceId({ engine: "auto", language: "en", voice: "af_bella" }), "kokoro:af_bella");
		assert.equal(voiceChoiceId({ engine: "cloud", language: "en", voice: "af_heart" }), "cloud:en");
		assert.equal(voiceChoiceId({ engine: "local", language: "cy", voice: "af_heart" }), "cloud:cy");
		assert.equal(voiceSettingsFor("kokoro:af_nobody"), null);
		assert.equal(voiceSettingsFor("cloud:xx"), null);
		assert.equal(voiceSettingsFor("speech:en"), null);
	});
});
