"use client";

/**
 * GAPLESS CLIP PLAYBACK (local voice wave, 2026-11-27): one AudioContext
 * for the teacher's voice, and every clip decoded into it. The old path
 * made a fresh HTMLAudioElement per sentence; each one re-buffered and
 * restarted, which is most of what "not smooth" meant, independent of
 * which model produced the audio.
 *
 * Local clips arrive as Float32 PCM at 24 kHz; cloud clips as MP3 from
 * /api/tts. Either way the queue owns the decode. There is no scheduling
 * window: clips play back to back at `currentTime + 20ms`, and the only
 * gap left is the queue's decode time (milliseconds) between sentences.
 */

export type AudioClip =
	| { kind: "pcm"; pcm: Float32Array; sampleRate: number }
	| { kind: "mp3"; data: ArrayBuffer };

let context: AudioContext | null = null;
let generation = 0;
const playing = new Set<AudioBufferSourceNode>();

function audioContext(): AudioContext {
	if (!context) {
		const Ctor = window.AudioContext ??
			(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
		if (!Ctor) throw new Error("Audio playback is not available.");
		context = new Ctor();
	}
	return context;
}

function toBuffer(ctx: AudioContext, clip: AudioClip): AudioBuffer | Promise<AudioBuffer> {
	if (clip.kind === "mp3") return ctx.decodeAudioData(clip.data.slice(0));
	// copyToChannel wants an ArrayBuffer-backed view; Kokoro hands back a
	// Float32Array whose buffer type is ArrayBufferLike at the type level.
	const pcm = new Float32Array(clip.pcm.length);
	pcm.set(clip.pcm);
	const buffer = ctx.createBuffer(1, pcm.length, clip.sampleRate);
	buffer.copyToChannel(pcm, 0);
	return buffer;
}

/** Play one clip to its end. Resolves early (and silently) if playback was
 *  stopped after this call began. */
export async function playClip(clip: AudioClip): Promise<void> {
	const ctx = audioContext();
	if (ctx.state === "suspended") await ctx.resume().catch(() => {});
	const startedAt = generation;
	const buffer = await toBuffer(ctx, clip);
	if (startedAt !== generation) return;
	await new Promise<void>((resolve) => {
		const source = ctx.createBufferSource();
		source.buffer = buffer;
		source.connect(ctx.destination);
		const done = () => {
			source.onended = null;
			try {
				source.disconnect();
			} catch {
				// already disconnected
			}
			playing.delete(source);
			resolve();
		};
		source.onended = done;
		playing.add(source);
		source.start(ctx.currentTime + 0.02);
	});
}

/** Stop every scheduled clip and invalidate clips still decoding. */
export function stopPlayback(): void {
	generation++;
	for (const source of playing) {
		try {
			source.stop();
		} catch {
			// not started yet
		}
	}
	playing.clear();
}

/** Unlock the context from a user gesture (the voice-mode click), so the
 *  first teacher sentence is not swallowed by autoplay policy. */
export function primePlayback(): void {
	try {
		void audioContext().resume().catch(() => {});
	} catch {
		// No audio device; the read-aloud error path reports it.
	}
}
