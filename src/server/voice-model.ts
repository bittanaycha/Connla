/**
 * THE LOCAL VOICE WEIGHTS STORE (local voice, 2026-11-27): the Kokoro ONNX
 * files live under data/voice-model, not in the renderer's Cache Storage.
 *
 * The app server picks a fresh port on every launch, so browser storage is
 * scoped to an origin that dies with the process — weights cached there are
 * downloaded again on the next launch. This store gives them a home that
 * survives, and the route serves them as plain same-origin files, so the
 * "download once, then offline" promise holds. The renderer's remote model
 * host is pointed at /api/voice-model (lib/kokoro-tts.ts), and the browser
 * cache is disabled: the disk is the cache.
 *
 * The allowlist is deliberately narrow — one repo, one revision, model and
 * tokenizer files only. This route proxies arbitrary HTTP otherwise.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { PATHS } from "../../config.ts";

const HOST = "https://huggingface.co";
const OWNER = "onnx-community";
const NAME = "Kokoro-82M-v1.0-ONNX";
const ROOT = path.join(PATHS.data, "voice-model");
const MODEL_DIR = path.join(ROOT, OWNER, NAME, "resolve", "main", "onnx");

export interface VoiceModelFile {
	/** Absolute path under the data dir. */
	file: string;
	/** The Hub URL this file is mirrored from. */
	url: string;
	contentType: string;
}

/** Map URL segments to one allowlisted Hub file, or null. */
export function voiceModelFile(segments: readonly string[]): VoiceModelFile | null {
	if (segments.length < 5 || segments.length > 7) return null;
	if (segments[0] !== OWNER || segments[1] !== NAME) return null;
	// One revision only: the renderer never asks for another, and pinning it
	// keeps this from becoming a general Hub proxy.
	if (segments[2] !== "resolve" || segments[3] !== "main") return null;
	for (const segment of segments) {
		if (!segment || segment === "." || segment === ".." || segment.includes("\\") || segment.includes("/")) return null;
	}
	const name = segments.at(-1)!;
	if (!name.endsWith(".onnx") && !name.endsWith(".json")) return null;
	const file = path.join(ROOT, ...segments);
	if (!file.startsWith(ROOT + path.sep)) return null;
	return {
		file,
		url: `${HOST}/${segments.join("/")}`,
		contentType: name.endsWith(".onnx") ? "application/octet-stream" : "application/json",
	};
}

/** The two weight files the renderer can ask for — fp32 for the WebGPU
 *  engine, quantised for the WASM fallback. */
const WEIGHT_FILES = ["model.onnx", "model_quantized.onnx"];

/** Whether the weights the engine will actually load are on disk. A stale
 *  fp16 file from an older build does not count: the WebGPU engine reads
 *  model.onnx, and answering true would leave the settings row claiming a
 *  download that still has to happen. */
export function voiceModelDownloaded(): boolean {
	return WEIGHT_FILES.some((name) => {
		try {
			return fs.statSync(path.join(MODEL_DIR, name)).size > 1_000_000;
		} catch {
			return false;
		}
	});
}

export async function removeVoiceModel(): Promise<void> {
	await fsp.rm(ROOT, { recursive: true, force: true });
}

function headers(entry: VoiceModelFile, length: string | null): Record<string, string> {
	const result: Record<string, string> = {
		"content-type": entry.contentType,
		// The disk is the cache; a browser copy would only duplicate 325 MB
		// per origin (every launch is a new origin).
		"cache-control": "no-store",
	};
	if (length) result["content-length"] = length;
	return result;
}

/** Copy the upstream body to disk while the client reads the same bytes.
 *  `.part` until the last chunk lands, so a dropped download is never
 *  mistaken for a complete file. */
async function persist(file: string, body: ReadableStream<Uint8Array>): Promise<void> {
	await fsp.mkdir(path.dirname(file), { recursive: true });
	const temp = `${file}.part`;
	const out = fs.createWriteStream(temp);
	try {
		for await (const chunk of Readable.fromWeb(body as import("node:stream/web").ReadableStream<Uint8Array>)) {
			if (!out.write(chunk)) {
				await new Promise<void>((resolve) => out.once("drain", resolve));
			}
		}
		await new Promise<void>((resolve, reject) => out.end((error?: Error | null) => (error ? reject(error) : resolve())));
		await fsp.rename(temp, file);
	} catch {
		out.destroy();
		await fsp.rm(temp, { force: true }).catch(() => {});
	}
}

/** Serve one model file, downloading it from the Hub on first use. */
export async function serveVoiceModel(segments: readonly string[], request: Request): Promise<Response> {
	const entry = voiceModelFile(segments);
	if (!entry) return new Response("Not found", { status: 404 });
	try {
		if (fs.existsSync(entry.file)) {
			const size = fs.statSync(entry.file).size;
			const body = Readable.toWeb(fs.createReadStream(entry.file)) as ReadableStream<Uint8Array>;
			return new Response(body, { headers: headers(entry, String(size)) });
		}
		const upstream = await fetch(entry.url, { signal: request.signal });
		if (!upstream.ok || !upstream.body) {
			return new Response("Voice model download failed", { status: 502 });
		}
		const [client, disk] = upstream.body.tee();
		void persist(entry.file, disk);
		return new Response(client, {
			headers: headers(entry, upstream.headers.get("content-length")),
		});
	} catch {
		return new Response("Voice model download failed", { status: 502 });
	}
}
