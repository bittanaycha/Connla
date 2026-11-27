import assert from "node:assert/strict";
import { test } from "node:test";
import { ambientInputId } from "../lib/dictation-stream";

type Device = Pick<MediaDeviceInfo, "kind" | "deviceId" | "label">;

const input = (deviceId: string, label: string): Device => ({ kind: "audioinput", deviceId, label });
const output = (deviceId: string, label: string): Device => ({ kind: "audiooutput", deviceId, label });

test("a Bluetooth default input yields the built-in microphone", () => {
	assert.equal(
		ambientInputId([
			input("default", "Default - Inari (Bluetooth)"),
			input("bt", "Inari (Bluetooth)"),
			input("builtin", "MacBook Air Microphone (Built-in)"),
			output("default", "Default - Inari (Bluetooth)"),
		]),
		"builtin",
	);
});

test("a built-in default input keeps the default", () => {
	assert.equal(
		ambientInputId([
			input("default", "Default - MacBook Air Microphone (Built-in)"),
			input("builtin", "MacBook Air Microphone (Built-in)"),
		]),
		null,
	);
});

test("Bluetooth with no built-in alternative keeps the default", () => {
	assert.equal(
		ambientInputId([
			input("default", "Default - AirPods Pro (Bluetooth)"),
			input("bt", "AirPods Pro (Bluetooth)"),
		]),
		null,
	);
});

test("output-only and blank-id entries are ignored", () => {
	assert.equal(
		ambientInputId([
			output("default", "Default - Inari (Bluetooth)"),
			input("", "Inari (Bluetooth)"),
			input("builtin", "iMac Microphone (Built-in)"),
		]),
		null,
	);
});

test("no devices at all keeps the default", () => {
	assert.equal(ambientInputId([]), null);
});
