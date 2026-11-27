import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FACTORY_SETTINGS, sanitizeUserSettings } from "../src/core/settings.ts";
import { resolveSettings } from "../src/core/settings-resolution.ts";
import { parseVoiceSettingsBody } from "../src/server/settings-body.ts";

describe("voice mode settings", () => {
	const defaults = { enabled: false, engine: "auto", language: "en", voice: "bf_emma" } as const;

	it("defaults off, auto engine, local English Heart", () => {
		assert.deepEqual(FACTORY_SETTINGS.voice, defaults);
		assert.deepEqual(resolveSettings(null).voice, defaults);
		assert.deepEqual(resolveSettings({ version: 1 }).voice, defaults);
	});

	it("stores only known fields and drops invalid languages, engines and voices", () => {
		const record = sanitizeUserSettings({
			version: 1,
			voice: { enabled: true, engine: "local", language: "fr", voice: "ff_siwis", extra: 1 },
		});
		assert.deepEqual(record?.voice, { enabled: true, engine: "local", language: "fr", voice: "ff_siwis" });
		for (const voice of [
			null,
			[],
			"on",
			{ enabled: "yes" },
			{ language: "xx" },
			{ language: 3 },
			{ engine: "carrier-pigeon" },
			{ voice: "af_nobody" },
			{ voice: 7 },
		]) {
			const rec = sanitizeUserSettings({ version: 1, voice, general: { autoUpdate: false } });
			assert.deepEqual(rec?.voice, {}, String(voice));
			assert.deepEqual(resolveSettings(rec).voice, defaults);
			assert.equal(rec?.general?.autoUpdate, false);
		}
	});

	it("rejects bad API bodies and accepts a partial delta", () => {
		assert.deepEqual(parseVoiceSettingsBody({}), { ok: true, settings: {} });
		assert.deepEqual(parseVoiceSettingsBody({ enabled: true, language: "ja" }), {
			ok: true,
			settings: { enabled: true, language: "ja" },
		});
		assert.deepEqual(parseVoiceSettingsBody({ engine: "local", voice: "bf_emma" }), {
			ok: true,
			settings: { engine: "local", voice: "bf_emma" },
		});
		for (const body of [
			null,
			[],
			"on",
			{ enabled: "yes" },
			{ language: "xx" },
			{ language: 3 },
			{ engine: "nope" },
			{ voice: "af_nobody" },
			{ voice: 3 },
		]) {
			assert.equal(parseVoiceSettingsBody(body).ok, false, String(body));
		}
	});
});
