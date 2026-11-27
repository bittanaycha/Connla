"use client";

/**
 * THE SECOND MIC PATH (hands-free wave, 2026-11-27): the primitives every
 * dictation run needs, plus a stream class for listeners that want finals
 * LIVE.
 *
 * The manual dictation hook (components/dictation.tsx) is a DEFERRED
 * session: finals accumulate and land in the field once, at teardown. It
 * keeps its own run state and phase machine. What it shares with voice
 * mode is this layer: the token mint + warm cache, the app-lifetime
 * AudioContext and memoized worklet module, and now the Deepgram wire
 * protocol itself — the voice loop needs the same handshake, the same
 * pre-OPEN frame queue, and the same one-reconnect rule, but delivers
 * finals as they land.
 *
 * The wiring follows the manual path exactly (research pass in
 * docs/research/stt.md): bearer JWT subprotocol, mic-gated handshake,
 * queue-don't-drop until OPEN, CloseStream then a 3s safety net.
 */

import { deepgramListenUrl, type DictationLanguage } from "@/src/core";

export const WARM_TOKEN_TTL_MS = 3 * 60_000;

/** The client-authored KEYLESS line (zero-keys wave, owner 2026-09-25). */
export const DICTATION_KEYLESS = "Dictation needs a Deepgram key";

/** Mint a fresh short-lived token (the route holds the real key
 *  server-side). The keyless 503 (no DEEPGRAM_API_KEY) is the route's ONLY
 *  503 — the raw message is dev-speak, so the error becomes the short
 *  client-authored line. */
export async function mintFreshToken(): Promise<string> {
	const res = await fetch("/api/stt/token");
	const data = (await res.json()) as { token?: string; message?: string };
	if (!res.ok || !data.token) {
		if (res.status === 503) throw new Error(DICTATION_KEYLESS);
		throw new Error(data.message ?? `token route ${res.status}`);
	}
	return data.token;
}

export type WarmMinter = { mint: () => Promise<string>; refresh: () => void };

export function createWarmMinter(
	mint: () => Promise<string>,
	now: () => number = Date.now,
	ttlMs: number = WARM_TOKEN_TTL_MS,
): WarmMinter {
	let warm: { p: Promise<string>; at: number } | null = null;
	const m: WarmMinter = {
		mint: () => {
			if (!warm || now() - warm.at > ttlMs) {
				const p = mint().catch((e: unknown) => {
					warm = null; // failed mint: next call re-mints
					throw e;
				});
				warm = { p, at: now() };
			}
			return warm.p;
		},
		refresh: () => {
			warm = null;
			m.mint().catch(() => {}); // background best-effort
		},
	};
	return m;
}

export const warmTokens = createWarmMinter(mintFreshToken);

/* One app-lifetime AudioContext + a module-load memo (mitigation C,
 * owner 2026-09-27). Created under the first click gesture and never
 * closed — per-run nodes disconnect at teardown instead. */
let sharedCtx: AudioContext | null = null;
let workletModule: Promise<void> | null = null;

export function ensureAudioGraph(): { ctx: AudioContext; module: Promise<void> } {
	if (!sharedCtx) sharedCtx = new AudioContext({ sampleRate: 16000 });
	if (!workletModule) {
		workletModule = sharedCtx.audioWorklet.addModule("/worklets/pcm-capture.js").catch((e: unknown) => {
			workletModule = null; // failed load: retry next run
			throw e;
		});
	}
	return { ctx: sharedCtx, module: workletModule };
}

/** The mic FAILED, not the service: the message the UI shows. */
export function microphoneError(e: unknown): string {
	return e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError")
		? "Microphone permission denied"
		: e instanceof Error
			? e.message
			: "mic unavailable";
}

const MIC_CONSTRAINTS: MediaStreamConstraints = {
	audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
};

/** Labels that mean "the default input would put a Bluetooth headset into
 *  call mode" and "this one is wired into the machine". */
const BLUETOOTH_INPUT = /bluetooth|airpods|buds|beats|jabra|bose|wh-1000|soundcore|inari|headset/i;
const BUILT_IN_INPUT = /built-in|built in|macbook|imac|studio display|internal/i;

/**
 * The microphone the ambient listener should capture from (2026-11-27
 * voice fix). Opening the DEFAULT input while a Bluetooth headset is the
 * default output flips macOS into HFP: the headset's output drops from
 * 44.1 kHz stereo to 16 kHz mono and every spoken sentence turns choppy and
 * robotic. When the default input is Bluetooth and a built-in input exists,
 * capture there instead; the headset stays on A2DP. `null` = use the default
 * (already built-in, or no better option).
 */
export function ambientInputId(
	devices: readonly Pick<MediaDeviceInfo, "kind" | "deviceId" | "label">[],
): string | null {
	const inputs = devices.filter((device) => device.kind === "audioinput" && device.deviceId);
	const fallback = inputs.find((device) => device.deviceId === "default") ?? inputs[0];
	if (!fallback || !BLUETOOTH_INPUT.test(fallback.label)) return null;
	const builtIn = inputs.find(
		(device) => device.deviceId !== "default" && BUILT_IN_INPUT.test(device.label),
	);
	return builtIn?.deviceId ?? null;
}

interface ResultsMessage {
	type?: string;
	is_final?: boolean;
	channel?: { alternatives?: Array<{ transcript?: string }> };
}

export interface DictationStreamOptions {
	/** Route the mic away from a Bluetooth default input (ambient listener). */
	preferBuiltInMic?: boolean;
}

export interface DictationStreamHandlers {
	/** A final transcript landed. */
	onFinal: (text: string) => void;
	/** The socket is open and audio is flowing (protocol-level). */
	onOpen: () => void;
	/** The run is over, for any reason. Fires once. */
	onEnd: () => void;
	/** A service failure worth showing; the run may still end separately. */
	onError: (message: string) => void;
	/** Latest RMS from the worklet, for a meter. */
	onLevel?: (rms: number) => void;
}

/**
 * One live mic → Deepgram run. `start()` resolves when capture is up and
 * the socket has been opened (or rejects before that); `stop()` closes the
 * mic first, asks Deepgram to flush, and waits for the close or the safety
 * net. `abort()` is the cancel path: no flush, immediate teardown.
 */
export class DictationStream {
	private language: DictationLanguage;
	private handlers: DictationStreamHandlers;
	private options: DictationStreamOptions;
	private ws: WebSocket | null = null;
	private stream: MediaStream | null = null;
	private source: MediaStreamAudioSourceNode | null = null;
	private worklet: AudioWorkletNode | null = null;
	private pending: ArrayBuffer[] = [];
	private generation = 0;
	private reconnected = false;
	private safety: ReturnType<typeof setTimeout> | null = null;
	private ended = false;

	constructor(
		language: DictationLanguage,
		handlers: DictationStreamHandlers,
		options: DictationStreamOptions = {},
	) {
		this.language = language;
		this.handlers = handlers;
		this.options = options;
	}

	/** The mic to open for this run. Held as a method so the ambient path can
	 *  wait for enumerateDevices() without delaying the token mint. */
	private async openMic(): Promise<MediaStream> {
		const audio: MediaTrackConstraints = {
			...(MIC_CONSTRAINTS.audio as MediaTrackConstraints),
		};
		if (this.options.preferBuiltInMic) {
			try {
				const deviceId = ambientInputId(await navigator.mediaDevices.enumerateDevices());
				if (deviceId) audio.deviceId = { exact: deviceId };
			} catch {
				// Enumeration failed: keep the default input.
			}
		}
		return navigator.mediaDevices.getUserMedia({ audio });
	}

	async start(): Promise<void> {
		const gen = ++this.generation;
		this.ended = false;
		this.reconnected = false;
		this.pending = [];
		const tokenPromise = warmTokens.mint();
		tokenPromise.catch(() => {}); // surfaced below; no unhandled rejection
		const micPromise = this.openMic();
		let stream: MediaStream;
		try {
			stream = await micPromise;
			if (gen !== this.generation) {
				for (const track of stream.getTracks()) track.stop();
				return;
			}
			this.stream = stream;
			const { ctx, module } = ensureAudioGraph();
			await module;
			if (ctx.state === "suspended") await ctx.resume();
			if (gen !== this.generation) return;
			const worklet = new AudioWorkletNode(ctx, "pcm-capture");
			this.worklet = worklet;
			worklet.port.onmessage = (e) => {
				const msg = e.data as { type: string; rms?: number; buffer?: ArrayBuffer };
				if (msg.type === "level") {
					this.handlers.onLevel?.(msg.rms ?? 0);
				} else if (msg.type === "audio") {
					const ws = this.ws;
					if (ws && ws.readyState === WebSocket.OPEN) ws.send(msg.buffer!);
					else {
						this.pending.push(msg.buffer!);
						if (this.pending.length > 256) this.pending.shift();
					}
				}
			};
			const source = ctx.createMediaStreamSource(stream);
			this.source = source;
			source.connect(worklet);
			worklet.connect(ctx.destination);
		} catch (e) {
			this.abort();
			throw new Error(microphoneError(e));
		}
		let token: string;
		try {
			token = await tokenPromise;
		} catch (e) {
			this.abort();
			throw e instanceof Error ? e : new Error("token unavailable");
		}
		if (gen !== this.generation) return;
		this.open(gen, token);
	}

	/** Mic first (no more audio enqueues), then CloseStream + safety net. */
	stop(): void {
		if (this.ended) return;
		this.stopCapture();
		const ws = this.ws;
		if (ws && ws.readyState === WebSocket.OPEN) {
			try {
				ws.send(JSON.stringify({ type: "CloseStream" }));
			} catch {
				this.end();
				return;
			}
			this.safety = setTimeout(() => this.end(), 3000);
		} else {
			this.end();
		}
	}

	/** Cancel: discard the run without waiting for Deepgram to flush. */
	abort(): void {
		this.generation++;
		this.stopCapture();
		this.end();
	}

	private open(gen: number, token: string): void {
		// Minted JWTs authenticate via the "bearer" subprotocol — ["token", jwt]
		// is rejected at the handshake (verified live; "token" is for raw keys).
		const ws = new WebSocket(deepgramListenUrl(this.language), ["bearer", token]);
		this.ws = ws;
		ws.addEventListener("open", () => {
			if (gen !== this.generation) return;
			for (const frame of this.pending) ws.send(frame);
			this.pending = [];
			this.handlers.onOpen();
		});
		ws.addEventListener("message", (ev) => {
			if (gen !== this.generation) return;
			let msg: ResultsMessage;
			try {
				msg = JSON.parse(ev.data as string) as ResultsMessage;
			} catch {
				return;
			}
			if (msg.type !== "Results" || !msg.is_final) return;
			const text = msg.channel?.alternatives?.[0]?.transcript;
			if (typeof text === "string" && text.trim()) this.handlers.onFinal(text.trim());
		});
		ws.addEventListener("close", (ev) => {
			if (gen !== this.generation) return;
			if (ev.code === 1000) {
				this.end();
				return;
			}
			if (!this.reconnected) {
				this.reconnected = true;
				mintFreshToken() // always FRESH — a stale warm token is the likely culprit
					.then((t) => {
						if (gen === this.generation) this.open(gen, t);
					})
					.catch(() => {
						if (gen !== this.generation) return;
						this.handlers.onError("Deepgram reconnect failed");
						this.end();
					});
			} else {
				this.handlers.onError(`Deepgram connection lost (${ev.code})`);
				this.end();
			}
		});
	}

	private stopCapture(): void {
		for (const track of this.stream?.getTracks() ?? []) track.stop();
		this.stream = null;
		this.source?.disconnect();
		this.source = null;
		this.worklet?.disconnect();
		this.worklet = null;
		this.pending = [];
	}

	private end(): void {
		if (this.ended) return;
		this.ended = true;
		if (this.safety) {
			clearTimeout(this.safety);
			this.safety = null;
		}
		this.stopCapture();
		const ws = this.ws;
		this.ws = null;
		if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
			try {
				ws.close();
			} catch {
				// already closed
			}
		}
		this.handlers.onEnd();
	}
}
