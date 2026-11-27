import assert from "node:assert/strict";
import test from "node:test";
import { voiceModelFile } from "../src/server/voice-model.ts";

const BASE = ["onnx-community", "Kokoro-82M-v1.0-ONNX", "resolve", "main"];

test("voice model store: maps the model and tokenizer files", () => {
	for (const name of ["onnx/model.onnx", "onnx/model_quantized.onnx", "config.json", "tokenizer.json"]) {
		const entry = voiceModelFile([...BASE, ...name.split("/")]);
		assert.ok(entry, name);
		assert.match(entry.url, /^https:\/\/huggingface\.co\/onnx-community\/Kokoro-82M-v1\.0-ONNX\/resolve\/main\//);
		assert.equal(entry.contentType, name.endsWith(".onnx") ? "application/octet-stream" : "application/json");
	}
});

test("voice model store: rejects everything outside the allowlist", () => {
	assert.equal(voiceModelFile(["other", "Kokoro-82M-v1.0-ONNX", "resolve", "main", "onnx/model_fp16.onnx"]), null);
	assert.equal(voiceModelFile([...BASE, "refs", "pr", "onnx/model_fp16.onnx"]), null);
	assert.equal(voiceModelFile([...BASE, "onnx", "..", "secret.onnx"]), null);
	assert.equal(voiceModelFile([...BASE, "onnx", "model_fp16.onnx", "extra"]), null);
	assert.equal(voiceModelFile([...BASE, "onnx", "model_fp16.bin"]), null);
	assert.equal(voiceModelFile([...BASE, "onnx", "model_fp16.onnx?x"]), null);
});
