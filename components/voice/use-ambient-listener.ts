"use client";

/**
 * THE AMBIENT MIC (hands-free wave, 2026-11-27): a Deepgram run that is
 * opened by policy, not by a click. Voice mode opens it for the windows
 * where the learner may speak — while the teacher is reading, and while a
 * revealed question waits — and closes it everywhere else, so the system
 * microphone indicator tracks the lesson rather than the tab.
 *
 * It is the same transport as dictation (lib/dictation-stream), with the
 * transcript delivered live to the loop instead of buffered for a field.
 * `enabled` is the window, not the setting: the loop debounces the edges
 * so a pause between sentences does not tear the socket down.
 */

import { useEffect, useRef, useState } from "react";
import { DictationStream } from "@/lib/dictation-stream";
import type { DictationLanguage } from "@/src/core";

export function useAmbientListener(options: {
	language: DictationLanguage;
	enabled: boolean;
	onFinal: (text: string) => void;
}): { listening: boolean; error: string | null } {
	const { language, enabled } = options;
	const finalRef = useRef(options.onFinal);
	finalRef.current = options.onFinal;
	const [listening, setListening] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!enabled) {
			setListening(false);
			return;
		}
		let live = true;
		const stream = new DictationStream(
			language,
			{
				onFinal: (text) => {
					if (live) finalRef.current(text);
				},
				onOpen: () => {
					if (!live) return;
					setListening(true);
					setError(null);
				},
				onEnd: () => {
					if (live) setListening(false);
				},
				onError: (message) => {
					if (!live) return;
					setListening(false);
					setError(message);
				},
			},
			// Capture from the built-in mic when the default input is a
			// Bluetooth headset: the headset then stays on A2DP instead of
			// dropping its output to 16 kHz HFP while the teacher speaks.
			{ preferBuiltInMic: true },
		);
		void stream.start().catch((cause: unknown) => {
			if (!live) return;
			setListening(false);
			setError(cause instanceof Error ? cause.message : String(cause));
		});
		return () => {
			live = false;
			stream.abort();
			setListening(false);
		};
	}, [enabled, language]);

	return { listening, error };
}
