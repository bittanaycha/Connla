"use client";

/**
 * THE READ-ALOUD QUEUE (hands-free wave, 2026-11-27; local voice wave,
 * same day): sentences in, a voice out, in order, one at a time. The
 * queue exists because the teacher streams: each sentence is fetched as
 * soon as it is enqueued (two ahead of the one playing), so the gap
 * between sentences is a buffer, not a round trip.
 *
 * Two engines feed it. Local Kokoro clips arrive as Float32 PCM; cloud
 * clips (Azure → Edge) as MP3. The engine is resolved per sentence, not
 * per lesson: while the local model is still downloading the queue speaks
 * through the cloud, and the first sentence after "ready" switches to the
 * local voice without a reload. A local failure falls through to the
 * cloud, and a cloud failure to the OS voice — the only path for Scottish
 * Gaelic, where Edge has no voice.
 *
 * `stop()` is the "next"/"skip"/Esc path: it abandons everything queued,
 * aborts in-flight fetches, stops the AudioContext sources, and resolves
 * the in-flight playback promise so the pump can exit.
 */

import { useCallback, useEffect, useRef } from "react";
import {
	PRONOUNCE_BCP47,
	effectiveKokoroVoice,
	resolveVoiceEngine,
	type PronounceLanguage,
	type VoiceEngine,
} from "@/src/core";
import { speakableVoice } from "@/components/pronounce";
import { kokoroReady, primeKokoro, synthesizeKokoro } from "@/lib/kokoro-tts";
import { playClip, stopPlayback, type AudioClip } from "@/lib/playback";
import { fetchTtsBytes } from "@/lib/tts-audio";

/** How many sentences ahead of the playing one may be fetched. */
const PREFETCH = 2;

export interface ReadAloudVoice {
	language: PronounceLanguage;
	engine: VoiceEngine;
	voice?: string | null;
}

export interface ReadAloudState {
	speaking: boolean;
	/** The sentence being spoken right now (the echo guard's target). */
	current: string | null;
}

interface Entry {
	text: string;
	ready: Promise<AudioClip | null> | null;
}

export class ReadAloud {
	private voice: ReadAloudVoice;
	private entries: Entry[] = [];
	private index = 0;
	private generation = 0;
	private controller = new AbortController();
	private utterance: SpeechSynthesisUtterance | null = null;
	private wake: (() => void) | null = null;
	private pumping = false;
	private disposed = false;
	private onState: (state: ReadAloudState) => void;
	private onError: (message: string) => void;
	private speaking = false;
	private current: string | null = null;

	constructor(options: {
		voice: ReadAloudVoice;
		onState?: (state: ReadAloudState) => void;
		onError?: (message: string) => void;
	}) {
		this.voice = options.voice;
		this.onState = options.onState ?? (() => {});
		this.onError = options.onError ?? (() => {});
	}

	setVoice(voice: ReadAloudVoice): void {
		this.voice = voice;
	}

	/** Append sentences to the tail of the current speech run. */
	enqueue(sentences: string[]): void {
		if (this.disposed) return;
		for (const text of sentences) {
			if (!text.trim()) continue;
			this.entries.push({ text, ready: null });
		}
		this.startFetches();
		void this.pump();
	}

	stop(): void {
		this.generation++;
		this.controller.abort();
		this.controller = new AbortController();
		this.entries = [];
		this.index = 0;
		this.abandonPlayback();
		this.setState(null, false);
	}

	dispose(): void {
		this.disposed = true;
		this.stop();
	}

	/** True while the queue intends to speak (including the fetch gap). */
	get busy(): boolean {
		return this.index < this.entries.length;
	}

	private setState(current: string | null, speaking: boolean): void {
		if (this.current === current && this.speaking === speaking) return;
		this.current = current;
		this.speaking = speaking;
		this.onState({ speaking, current });
	}

	/** Fetch one sentence, local first when the local engine is resolved. */
	private async fetchClip(text: string, signal: AbortSignal): Promise<AudioClip | null> {
		const local =
			resolveVoiceEngine({ engine: this.voice.engine, language: this.voice.language }) === "local";
		if (local) {
			if (kokoroReady()) {
				try {
					const voice = effectiveKokoroVoice({
						language: this.voice.language,
						voice: this.voice.voice ?? undefined,
					});
					if (voice) {
						const { pcm, sampleRate } = await synthesizeKokoro(text, voice);
						return { kind: "pcm", pcm, sampleRate };
					}
				} catch {
					// A broken local session must not silence the lesson.
				}
			} else {
				// Let the download continue in the background; this sentence
				// and the next few use the cloud rather than waiting.
				primeKokoro();
			}
		}
		const bytes = await fetchTtsBytes(text, this.voice.language, signal);
		return bytes ? { kind: "mp3", data: bytes } : null;
	}

	/** Point the prefetch window at the playing sentence. */
	private startFetches(): void {
		for (let i = this.index; i < Math.min(this.entries.length, this.index + 1 + PREFETCH); i++) {
			const entry = this.entries[i];
			if (!entry || entry.ready) continue;
			const signal = this.controller.signal;
			entry.ready = this.fetchClip(entry.text, signal).catch(() => null);
		}
	}

	private abandonPlayback(): void {
		stopPlayback();
		if (this.utterance) {
			try {
				window.speechSynthesis?.cancel();
			} catch {
				// no speech engine
			}
			this.utterance = null;
		}
		const wake = this.wake;
		this.wake = null;
		wake?.();
	}

	private async pump(): Promise<void> {
		if (this.pumping) return;
		this.pumping = true;
		try {
			while (this.index < this.entries.length && !this.disposed) {
				const entry = this.entries[this.index]!;
				const generation = this.generation;
				const clip = await entry.ready;
				if (generation !== this.generation || this.disposed) break;
				let spoke = false;
				if (clip) spoke = await this.play(clip, entry.text);
				if (!spoke && generation === this.generation) spoke = await this.playSystem(entry.text);
				if (!spoke && generation === this.generation) {
					this.onError("That sentence could not be spoken.");
				}
				if (generation !== this.generation || this.disposed) break;
				this.index++;
				this.startFetches();
				if (this.index >= this.entries.length) {
					this.entries = [];
					this.index = 0;
					this.setState(null, false);
				}
			}
		} finally {
			this.pumping = false;
		}
	}

	/** Play one decoded clip. False means "use the next fallback". */
	private async play(clip: AudioClip, text: string): Promise<boolean> {
		if (this.wake) return false;
		return new Promise<boolean>((resolve) => {
			let settled = false;
			const finish = (ok: boolean) => {
				if (settled) return;
				settled = true;
				this.wake = null;
				resolve(ok);
			};
			this.wake = () => finish(false);
			this.setState(text, true);
			void playClip(clip)
				.then(() => finish(true))
				.catch(() => finish(false));
		});
	}

	private playSystem(text: string): Promise<boolean> {
		return new Promise((resolve) => {
			if (!("speechSynthesis" in window)) {
				this.onError("No cloud or system voice is available.");
				resolve(false);
				return;
			}
			const synth = window.speechSynthesis;
			const voice = speakableVoice(synth.getVoices(), this.voice.language);
			if (!voice) {
				this.onError("No system voice is installed for that language.");
				resolve(false);
				return;
			}
			const utterance = new SpeechSynthesisUtterance(text);
			utterance.lang = PRONOUNCE_BCP47[this.voice.language];
			utterance.voice = voice;
			let settled = false;
			let timer: ReturnType<typeof setTimeout> | undefined;
			const finish = (ok: boolean) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				this.wake = null;
				this.utterance = null;
				utterance.onend = null;
				utterance.onerror = null;
				resolve(ok);
			};
			this.wake = () => finish(false);
			this.utterance = utterance;
			this.setState(text, true);
			utterance.onend = () => finish(true);
			utterance.onerror = () => finish(false);
			// Engines occasionally drop onend; never hang the queue on it.
			timer = setTimeout(() => finish(true), Math.max(5000, text.length * 120));
			try {
				synth.speak(utterance);
			} catch {
				finish(false);
			}
		});
	}
}

/** One queue per mounted lesson surface. The voice is read through a ref
 *  on each fetch, so a settings change mid-lesson applies to the next
 *  sentence without rebuilding the queue. */
export function useReadAloud(
	voice: ReadAloudVoice,
	onState: (state: ReadAloudState) => void,
	onError: (message: string) => void,
): { enqueue: (sentences: string[]) => void; stop: () => void } {
	const stateRef = useRef(onState);
	const errorRef = useRef(onError);
	stateRef.current = onState;
	errorRef.current = onError;
	const queueRef = useRef<ReadAloud | null>(null);
	const voiceRef = useRef(voice);
	voiceRef.current = voice;

	useEffect(() => {
		const queue = new ReadAloud({
			voice: voiceRef.current,
			onState: (state) => stateRef.current(state),
			onError: (message) => errorRef.current(message),
		});
		queueRef.current = queue;
		return () => {
			queue.dispose();
			queueRef.current = null;
		};
		// The queue outlives voice changes; setVoice covers those.
	}, []);

	useEffect(() => {
		queueRef.current?.setVoice(voice);
	}, [voice.language, voice.engine, voice.voice]);

	const enqueue = useCallback((sentences: string[]) => queueRef.current?.enqueue(sentences), []);
	const stop = useCallback(() => queueRef.current?.stop(), []);
	return { enqueue, stop };
}
