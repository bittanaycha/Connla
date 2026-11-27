"use client";

/**
 * THE CLOUD SENTENCE (local voice wave, 2026-11-27): one sentence in,
 * MP3 bytes out of the existing /api/tts route (Azure → Edge). The route
 * caps a request at 1200 characters; sentence chunking already caps at
 * 1000, so the queue never has to split here.
 *
 * A null return is the queue's signal to use the OS voice; the caller
 * never sees the route's error text because a failed clip must not stop
 * the lesson.
 */

import type { PronounceLanguage } from "@/src/core";

export async function fetchTtsBytes(
	text: string,
	language: PronounceLanguage,
	signal?: AbortSignal,
): Promise<ArrayBuffer | null> {
	const params = new URLSearchParams({ lang: language, text });
	try {
		const response = await fetch(`/api/tts?${params.toString()}`, { signal });
		if (!response.ok) return null;
		const bytes = await response.arrayBuffer();
		return bytes.byteLength > 0 ? bytes : null;
	} catch {
		return null;
	}
}
