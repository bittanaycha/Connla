/**
 * THE TEACHER'S VOICE CATALOG (local voice wave, 2026-11-27). Voice mode
 * had one axis — the language — and the shared TTS chain picked the voice.
 * The local engine adds a second axis (Kokoro's named voices) and a third
 * (local or cloud), so the settings picker and the loop need one table
 * that answers: which voice is selected, which engine will actually serve
 * it, and what the other choices are.
 *
 * This module is pure. It does not import kokoro-js or touch the cache;
 * the loader (lib/kokoro-tts.ts) owns download and synthesis. Keeping the
 * table here means the settings sanitizer, the server parser, the picker
 * and the read-aloud queue all agree without a browser.
 */

import {
	PRONOUNCE_LANGUAGES,
	PRONOUNCE_LANGUAGE_NAMES,
	type PronounceLanguage,
} from "./pronounce.ts";

/** Auto = local where Kokoro covers the language, cloud otherwise. */
export type VoiceEngine = "auto" | "local" | "cloud";

export const VOICE_ENGINES: readonly VoiceEngine[] = ["auto", "local", "cloud"];

export function isVoiceEngine(value: unknown): value is VoiceEngine {
	return typeof value === "string" && (VOICE_ENGINES as readonly string[]).includes(value);
}

/** One Kokoro voice. Only the voices the app offers are listed; kokoro-js
 *  ships 54, most of them weaker than the ones kept here. */
export interface KokoroVoice {
	/** kokoro-js voice id, e.g. "af_heart". */
	id: string;
	name: string;
	/** The app's language bucket (en covers en-US and en-GB). */
	language: PronounceLanguage;
	/** The voice's own locale, for the picker label. */
	locale: string;
	/** The upstream quality grade (Kokoro VOICES.md), shown in the label. */
	grade: string;
}

export const KOKORO_VOICES: readonly KokoroVoice[] = [
	{ id: "af_heart", name: "Heart", language: "en", locale: "en-US", grade: "A" },
	{ id: "af_bella", name: "Bella", language: "en", locale: "en-US", grade: "A-" },
	{ id: "bf_emma", name: "Emma", language: "en", locale: "en-GB", grade: "B-" },
	{ id: "bm_george", name: "George", language: "en", locale: "en-GB", grade: "C" },
	{ id: "am_michael", name: "Michael", language: "en", locale: "en-US", grade: "C+" },
	{ id: "ff_siwis", name: "Siwis", language: "fr", locale: "fr-FR", grade: "B" },
	{ id: "ef_dora", name: "Dora", language: "es", locale: "es", grade: "B" },
	{ id: "em_alex", name: "Alex", language: "es", locale: "es", grade: "C" },
	{ id: "if_sara", name: "Sara", language: "it", locale: "it", grade: "B" },
	{ id: "im_nicola", name: "Nicola", language: "it", locale: "it", grade: "C" },
	{ id: "pf_dora", name: "Dora", language: "pt", locale: "pt-BR", grade: "B" },
	{ id: "pm_alex", name: "Alex", language: "pt", locale: "pt-BR", grade: "C" },
	{ id: "jf_alpha", name: "Alpha", language: "ja", locale: "ja", grade: "B" },
	{ id: "jm_kumo", name: "Kumo", language: "ja", locale: "ja", grade: "C" },
	{ id: "zf_xiaoxiao", name: "Xiaoxiao", language: "zh", locale: "zh", grade: "B" },
	{ id: "zm_yunjian", name: "Yunjian", language: "zh", locale: "zh", grade: "C" },
];

const BY_ID = new Map(KOKORO_VOICES.map((voice) => [voice.id, voice]));

/** The languages the local engine covers. Welsh, Irish and Gaelic are not
 *  in Kokoro 1.0; those stay on the cloud chain. */
export const KOKORO_LANGUAGES: readonly PronounceLanguage[] = Array.from(
	new Set(KOKORO_VOICES.map((voice) => voice.language)),
);

export function isKokoroVoice(id: unknown): id is string {
	return typeof id === "string" && BY_ID.has(id);
}

export function isKokoroLanguage(language: PronounceLanguage): boolean {
	return KOKORO_LANGUAGES.includes(language);
}

/** The voice a language uses when none (or a stale one) is stored. English
 *  defaults to the British voice (owner request, 2026-11-27): the app's
 *  read-aloud language has always been English (UK) — Kokoro's own English
 *  default is American, so the catalog names British explicitly. */
export function defaultKokoroVoice(language: PronounceLanguage): string | null {
	if (language === "en") return "bf_emma";
	const voice = KOKORO_VOICES.find((candidate) => candidate.language === language);
	return voice?.id ?? null;
}

/** The stored voice when it belongs to the stored language, else that
 *  language's default. A language switch never leaves a French voice
 *  reading English. */
export function effectiveKokoroVoice(
	settings: Pick<VoiceSettingsLike, "language" | "voice">,
): string | null {
	const voice = settings.voice ? BY_ID.get(settings.voice) : undefined;
	if (voice && voice.language === settings.language) return voice.id;
	return defaultKokoroVoice(settings.language);
}

interface VoiceSettingsLike {
	language: PronounceLanguage;
	voice?: string;
}

/** Which engine actually serves the selected voice. Auto prefers local
 *  where Kokoro has the language; an explicit local choice on a language
 *  Kokoro cannot speak falls back to the cloud rather than going silent. */
export function resolveVoiceEngine(
	settings: { engine?: VoiceEngine; language: PronounceLanguage },
): "local" | "cloud" {
	if (settings.engine === "cloud") return "cloud";
	if (settings.engine === "local")
		return isKokoroLanguage(settings.language) ? "local" : "cloud";
	return isKokoroLanguage(settings.language) ? "local" : "cloud";
}

/** One row of the settings picker: a concrete voice, the engine it runs
 *  on, and the settings triple selecting it produces. */
export interface VoiceChoice {
	id: string;
	engine: "local" | "cloud";
	language: PronounceLanguage;
	voice?: string;
	label: string;
	hint: string;
}

function localeLabel(voice: KokoroVoice): string {
	return voice.locale.replace("-", " ");
}

function localLabel(voice: KokoroVoice): string {
	return `${voice.name} — ${PRONOUNCE_LANGUAGE_NAMES[voice.language]} (${localeLabel(voice)})`;
}

function cloudLabel(language: PronounceLanguage): string {
	return `${PRONOUNCE_LANGUAGE_NAMES[language]} — cloud`;
}

export function voiceChoices(): VoiceChoice[] {
	const local: VoiceChoice[] = [];
	for (const language of PRONOUNCE_LANGUAGES) {
		for (const voice of KOKORO_VOICES.filter((candidate) => candidate.language === language)) {
			local.push({
				id: `kokoro:${voice.id}`,
				engine: "local",
				language,
				voice: voice.id,
				label: localLabel(voice),
				hint: `Kokoro, local · grade ${voice.grade}`,
			});
		}
	}
	const cloud: VoiceChoice[] = [];
	for (const language of PRONOUNCE_LANGUAGES) {
		cloud.push({
			id: `cloud:${language}`,
			engine: "cloud",
			language,
			label: cloudLabel(language),
			hint: "Azure when a key is present, otherwise Edge, then the Mac voice",
		});
	}
	return [...local, ...cloud];
}

/** The picker value for the stored settings. */
export function voiceChoiceId(settings: {
	engine?: VoiceEngine;
	language: PronounceLanguage;
	voice?: string;
}): string {
	if (resolveVoiceEngine(settings) === "local") {
		const voice = effectiveKokoroVoice(settings);
		if (voice) return `kokoro:${voice}`;
	}
	return `cloud:${settings.language}`;
}

/** Turn a picker value back into the settings triple. An unknown id
 *  returns null so the caller can leave the record untouched. A cloud
 *  choice keeps the stored Kokoro voice: it is unread until the language
 *  moves back to a local-capable one, and effectiveKokoroVoice then picks
 *  that language's default if the stored id belongs elsewhere. */
export function voiceSettingsFor(choiceId: string): {
	engine: VoiceEngine;
	language: PronounceLanguage;
	voice?: string;
} | null {
	if (choiceId.startsWith("kokoro:")) {
		const voice = BY_ID.get(choiceId.slice("kokoro:".length));
		if (!voice) return null;
		return { engine: "local", language: voice.language, voice: voice.id };
	}
	if (choiceId.startsWith("cloud:")) {
		const language = choiceId.slice("cloud:".length) as PronounceLanguage;
		if (!PRONOUNCE_LANGUAGES.includes(language)) return null;
		return { engine: "cloud", language };
	}
	return null;
}
