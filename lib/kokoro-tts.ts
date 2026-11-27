"use client";

/**
 * THE LOCAL TEACHER VOICE (local voice wave, 2026-11-27): Kokoro-82M in
 * the renderer, through transformers.js. No native module, no server
 * process, no key — the weights are fetched once from the Hugging Face
 * cache and every later synthesis is offline.
 *
 * Engine choice: WebGPU with the fp32 weights when an adapter exists,
 * WASM with the quantised weights otherwise. fp16 is not an option: on
 * Apple silicon the WebGPU execution provider corrupts Kokoro's waveform
 * with fp16 weights (garbled words, multi-second silences), while the same
 * weights on WASM are clean. fp32 on WebGPU is clean here at ~2x realtime.
 * A failed WebGPU session falls back to WASM in the same call, so a machine
 * with a broken GPU still speaks. The ONNX runtime's own wasm binaries are served from
 * /ort/ (scripts/copy-ort.mjs) rather than a CDN, so only the model
 * download ever needs the network.
 *
 * Status is a tiny external store: the settings row, the top-bar button
 * and the read-aloud queue all watch the same download without prop
 * drilling. `synthesizeKokoro` is the only entry point the queue needs.
 */

const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
const MODEL_CACHE = "transformers-cache";
const VOICE_CACHE = "kokoro-voices";
/** The runtime binaries copied into public/ort by scripts/copy-ort.mjs. */
const WASM_PATH = "/ort/";

export type KokoroState = "idle" | "loading" | "ready" | "error";

export interface KokoroStatus {
	state: KokoroState;
	/** 0–100 for the model file currently arriving, null when unknown. */
	progress: number | null;
	/** The file being fetched, for the settings row's detail line. */
	detail: string | null;
	error: string | null;
	device: "webgpu" | "wasm" | null;
}

let status: KokoroStatus = {
	state: "idle",
	progress: null,
	detail: null,
	error: null,
	device: null,
};
const listeners = new Set<() => void>();

function setStatus(next: Partial<KokoroStatus>): void {
	status = { ...status, ...next };
	for (const listener of listeners) listener();
}

export function kokoroStatus(): KokoroStatus {
	return status;
}

export function subscribeKokoro(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

type ProgressEvent = {
	status?: string;
	file?: string;
	name?: string;
	progress?: number;
	loaded?: number;
	total?: number;
};

function noteProgress(event: ProgressEvent): void {
	const file = event.file ?? event.name ?? null;
	if (event.status === "progress" || event.status === "download") {
		const total = event.total ?? 0;
		const loaded = event.loaded ?? 0;
		const progress = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : null;
		setStatus({
			state: "loading",
			progress,
			detail: file ? file.split("/").pop() ?? file : status.detail,
		});
	} else if (event.status === "done" && file) {
		setStatus({ detail: `${file.split("/").pop() ?? file} ready` });
	}
}

/** Exported so the dtype choice is pinned by a test: fp16 on WebGPU corrupts
 *  Kokoro's waveform on Apple silicon, so the GPU engine must ask for fp32. */
export async function pickEngine(): Promise<{ device: "webgpu" | "wasm"; dtype: "fp32" | "q8" }> {
	try {
		const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
		const adapter = await gpu?.requestAdapter();
		if (adapter) return { device: "webgpu", dtype: "fp32" };
	} catch {
		// WebGPU is optional; WASM is the floor.
	}
	return { device: "wasm", dtype: "q8" };
}

type KokoroTts = {
	generate(text: string, options: { voice: string }): Promise<{
		audio: Float32Array;
		sampling_rate: number;
	}>;
};

let loading: Promise<KokoroTts> | null = null;

async function load(): Promise<KokoroTts> {
	const { KokoroTTS } = await import("kokoro-js");
	const { env } = await import("@huggingface/transformers");
	// The weights are served by the app itself (src/server/voice-model.ts),
	// not by the Hub: the server port changes every launch, so browser
	// storage is an origin that dies with the process. One disk copy, then
	// no network. kokoro-js drives the same transformers environment this
	// module configures (its exported `env` is only the wasmPaths proxy).
	env.remoteHost = `${window.location.origin}/api/voice-model`;
	// The server's disk copy is the cache; a browser copy would only
	// duplicate 325 MB into an origin-scoped store.
	env.useBrowserCache = false;
	const wasm = env.backends.onnx.wasm;
	if (wasm) {
		wasm.wasmPaths = WASM_PATH;
		// The packaged app is not cross-origin isolated, so SharedArrayBuffer
		// is unavailable and the threaded wasm build would fail its probe.
		wasm.numThreads = 1;
	}
	const choice = await pickEngine();
	setStatus({ state: "loading", progress: null, detail: null, error: null, device: choice.device });
	try {
		return (await KokoroTTS.from_pretrained(MODEL_ID, {
			device: choice.device,
			dtype: choice.dtype,
			progress_callback: noteProgress,
		})) as unknown as KokoroTts;
	} catch (error) {
		if (choice.device !== "webgpu") throw error;
		// A GPU session that cannot start still leaves the weights cached;
		// retain the WASM fallback rather than going silent.
		setStatus({ device: "wasm", detail: "GPU unavailable, using the CPU voice" });
		return (await KokoroTTS.from_pretrained(MODEL_ID, {
			device: "wasm",
			dtype: "q8",
			progress_callback: noteProgress,
		})) as unknown as KokoroTts;
	}
}

/** Load (or reuse) the model. Concurrent callers share one download. */
export function ensureKokoro(): Promise<KokoroTts> {
	if (!loading) {
		loading = load()
			.then((tts) => {
				setStatus({ state: "ready", progress: 100, error: null });
				return tts;
			})
			.catch((error: unknown) => {
				loading = null;
				setStatus({
					state: "error",
					progress: null,
					error: error instanceof Error ? error.message : "The local voice could not start.",
				});
				throw error;
			});
	}
	return loading;
}

/** Start the download in the background without waiting for speech. */
export function primeKokoro(): void {
	if (status.state === "idle" || status.state === "error") void ensureKokoro().catch(() => {});
}

/** True once the model has loaded in this session. The queue uses it to
 *  decide local versus cloud mid-turn. */
export function kokoroReady(): boolean {
	return status.state === "ready";
}

export interface KokoroClip {
	pcm: Float32Array;
	sampleRate: number;
}

/** Synthesize one sentence. Throws when the local engine is unavailable. */
export async function synthesizeKokoro(text: string, voice: string): Promise<KokoroClip> {
	const tts = await ensureKokoro();
	const audio = await tts.generate(text, { voice });
	return { pcm: audio.audio, sampleRate: audio.sampling_rate || 24000 };
}

async function cacheKeys(name: string): Promise<string[]> {
	if (typeof caches === "undefined") return [];
	try {
		const cache = await caches.open(name);
		return (await cache.keys()).map((request) => request.url);
	} catch {
		return [];
	}
}

/** Whether the server already holds the weights (the settings row reads
 *  this before the session has loaded anything). */
export async function isKokoroDownloaded(): Promise<boolean> {
	try {
		const response = await fetch("/api/voice-model", { cache: "no-store" });
		if (!response.ok) return false;
		const body = (await response.json()) as { downloaded?: unknown };
		return body.downloaded === true;
	} catch {
		return false;
	}
}

/** Delete the weights and every downloaded voice, and forget the loaded
 *  model. The next enable downloads again. */
export async function removeKokoro(): Promise<void> {
	await fetch("/api/voice-model", { method: "DELETE" }).catch(() => {});
	for (const name of [MODEL_CACHE, VOICE_CACHE]) {
		try {
			const cache = await caches.open(name);
			for (const request of await cache.keys()) {
				const url = request.url;
				if (url.includes("Kokoro-82M-v1.0-ONNX") || url.includes("/voices/")) {
					await cache.delete(request);
				}
			}
		} catch {
			// No cache in this context; nothing to remove.
		}
	}
	loading = null;
	setStatus({ state: "idle", progress: null, detail: null, error: null, device: null });
}
