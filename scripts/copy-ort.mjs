#!/usr/bin/env node
/**
 * Copies ONNX Runtime's wasm binaries into public/ort (local voice wave,
 * 2026-11-27). transformers.js loads them from a URL at first inference;
 * serving them from the app beats a CDN call and keeps the packaged
 * lesson working offline after the model download.
 *
 * Idempotent and size-aware: the four files total ~32 MB, so a dev
 * restart with unchanged node_modules does nothing.
 */
import { mkdir, stat, copyFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "node_modules", "onnxruntime-web", "dist");
const OUT = path.join(ROOT, "public", "ort");
const FILES = [
	"ort-wasm-simd-threaded.mjs",
	"ort-wasm-simd-threaded.wasm",
	"ort-wasm-simd-threaded.jsep.mjs",
	"ort-wasm-simd-threaded.jsep.wasm",
];

async function size(file) {
	try {
		return (await stat(file)).size;
	} catch {
		return -1;
	}
}

async function main() {
	if ((await size(SRC)) < 0) {
		console.error("[copy-ort] onnxruntime-web is not installed — run npm install first.");
		process.exitCode = 1;
		return;
	}
	await mkdir(OUT, { recursive: true });
	let copied = 0;
	for (const name of FILES) {
		const from = path.join(SRC, name);
		const to = path.join(OUT, name);
		if ((await size(from)) < 0) {
			console.error(`[copy-ort] missing ${name} in onnxruntime-web/dist`);
			process.exitCode = 1;
			continue;
		}
		if ((await size(to)) === (await size(from))) continue;
		await copyFile(from, to);
		copied++;
	}
	if (copied > 0) console.log(`[copy-ort] copied ${copied} file(s) to public/ort`);
}

await main();
