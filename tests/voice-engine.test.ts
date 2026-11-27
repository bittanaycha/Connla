import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { pickEngine } from "../lib/kokoro-tts.ts";

const ORIGINAL = Object.getOwnPropertyDescriptor(globalThis, "navigator");

function setNavigator(value: unknown): void {
	Object.defineProperty(globalThis, "navigator", { value, configurable: true });
}

after(() => {
	if (ORIGINAL) Object.defineProperty(globalThis, "navigator", ORIGINAL);
});

describe("local voice engine", () => {
	it("asks WebGPU for fp32 weights", async () => {
		setNavigator({ gpu: { requestAdapter: async () => ({}) } });
		// fp16 on the WebGPU execution provider corrupts Kokoro's waveform
		// (garbled words, multi-second silences) on Apple silicon.
		assert.deepEqual(await pickEngine(), { device: "webgpu", dtype: "fp32" });
	});

	it("falls back to quantised WASM without an adapter", async () => {
		setNavigator({ gpu: { requestAdapter: async () => null } });
		assert.deepEqual(await pickEngine(), { device: "wasm", dtype: "q8" });
	});

	it("falls back when WebGPU is absent or throws", async () => {
		setNavigator(undefined);
		assert.deepEqual(await pickEngine(), { device: "wasm", dtype: "q8" });
		setNavigator({
			gpu: {
				requestAdapter: async () => {
					throw new Error("no adapter");
				},
			},
		});
		assert.deepEqual(await pickEngine(), { device: "wasm", dtype: "q8" });
	});
});
