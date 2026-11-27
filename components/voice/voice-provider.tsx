"use client";

/**
 * VOICE MODE'S SETTINGS CHANNEL (hands-free wave, 2026-11-27; local voice
 * wave, same day): the one reader every chat surface uses for the voice
 * switch, the engine, and the teacher's voice. The delta comes from
 * GET /api/settings once per launch — the same load AppearanceProvider
 * makes — and both writers feed it back: Settings → Voice through
 * onVoiceChange, and the always-visible top-bar button through
 * updateVoice, which writes the section itself.
 *
 * `updateVoice` is optimistic: the button flips instantly, the PUT runs,
 * and a rejected write restores the previous section and surfaces the
 * error. It waits for the initial GET before merging, because the PUT is
 * replace-whole — sending a patch over an unknown record would reset the
 * fields the patch does not mention.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
	FACTORY_SETTINGS,
	isVoiceEngine,
	type PronounceLanguage,
	type VoiceEngine,
	type VoiceSettings,
} from "@/src/core";
import { notifySettingsSaved } from "@/components/settings-signal";

export interface ResolvedVoice {
	enabled: boolean;
	engine: VoiceEngine;
	language: PronounceLanguage;
	voice: string | null;
}

/** Absent overrides resolve to the factory defaults — voice mode off,
 *  auto engine, the English (UK) voice. */
export function resolveVoice(delta: VoiceSettings | undefined): ResolvedVoice {
	return {
		enabled: delta?.enabled ?? FACTORY_SETTINGS.voice.enabled,
		engine: isVoiceEngine(delta?.engine) ? delta.engine : FACTORY_SETTINGS.voice.engine,
		language: delta?.language ?? FACTORY_SETTINGS.voice.language,
		voice: delta?.voice ?? FACTORY_SETTINGS.voice.voice ?? null,
	};
}

interface VoiceContextValue {
	voice: ResolvedVoice;
	delta: VoiceSettings | undefined;
	onVoiceChange: (next: VoiceSettings | undefined) => void;
	/** Persist a patch of the voice section. Resolves false on a rejected
	 *  write (the previous section is restored). */
	updateVoice: (patch: Partial<VoiceSettings>) => Promise<boolean>;
	pending: boolean;
	error: string | null;
}

const VoiceContext = createContext<VoiceContextValue>({
	voice: resolveVoice(undefined),
	delta: undefined,
	onVoiceChange: () => {},
	updateVoice: async () => false,
	pending: false,
	error: null,
});

export function useVoice(): VoiceContextValue {
	return useContext(VoiceContext);
}

export function VoiceProvider({ children }: { children: React.ReactNode }) {
	const [delta, setDelta] = useState<VoiceSettings | undefined>(undefined);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const deltaRef = useRef<VoiceSettings | undefined>(undefined);
	const initial = useRef<Promise<void> | null>(null);

	deltaRef.current = delta;

	useEffect(() => {
		let live = true;
		const request = fetch("/api/settings")
			.then((response) => (response.ok ? response.json() : null))
			.then((body: { settings?: { voice?: VoiceSettings } | null } | null) => {
				if (!live) return;
				setDelta(body?.settings?.voice);
				deltaRef.current = body?.settings?.voice;
			})
			.catch(() => {});
		initial.current = request;
		return () => {
			live = false;
		};
	}, []);

	const onVoiceChange = useCallback((next: VoiceSettings | undefined) => {
		setDelta(next);
		deltaRef.current = next;
		setError(null);
	}, []);

	const updateVoice = useCallback(async (patch: Partial<VoiceSettings>): Promise<boolean> => {
		// The initial GET must land before a replace-whole PUT, or the
		// untouched fields would be dropped to their factory defaults.
		await initial.current;
		const before = deltaRef.current;
		const next: VoiceSettings = { ...(before ?? {}), ...patch };
		setDelta(next);
		deltaRef.current = next;
		setPending(true);
		setError(null);
		try {
			const response = await fetch("/api/settings/voice", {
				method: "PUT",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(next),
			});
			if (!response.ok) {
				const body = (await response.json().catch(() => null)) as { error?: string } | null;
				setDelta(before);
				deltaRef.current = before;
				setError(body?.error ?? "The voice setting could not be saved.");
				return false;
			}
			const body = (await response.json()) as { settings?: { voice?: VoiceSettings } };
			const stored = body.settings?.voice;
			setDelta(stored);
			deltaRef.current = stored;
			notifySettingsSaved("voice");
			return true;
		} catch {
			setDelta(before);
			deltaRef.current = before;
			setError("The voice setting could not be saved.");
			return false;
		} finally {
			setPending(false);
		}
	}, []);

	const voice = useMemo(() => resolveVoice(delta), [delta]);
	const value = useMemo(
		() => ({ voice, delta, onVoiceChange, updateVoice, pending, error }),
		[voice, delta, onVoiceChange, updateVoice, pending, error],
	);

	return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}
