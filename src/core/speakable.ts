/**
 * SPEAKABLE TEXT (hands-free wave, 2026-11-27): the teacher writes
 * Markdown; the read-aloud needs prose. One pure module, two jobs:
 *
 *  - `stripMarkdown` turns a rendered turn's source into the words a voice
 *    should say: link labels stay, images and code blocks go, tables read
 *    as lists, math is dropped rather than spelled out.
 *  - `takeSpeakable` cuts the streamed text at SENTENCE boundaries only,
 *    from a cursor, so a sentence is spoken once no matter how many
 *    deltas arrive. Newlines are always safe; abbreviation dots are not.
 *
 * The cursor is text-length plus code-fence state. Nothing here touches
 * the DOM or the network: tests can drive it with a string.
 */

/** One TTS request must stay under the route's 1200-character cap. */
export const MAX_SPEECH_CHARS = 1000;

/** Dots that end an abbreviation, not a sentence. Lowercase, no final dot
 *  unless the abbreviation itself carries one. */
const ABBREVIATIONS = new Set([
	"mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "vs", "etc", "cf",
	"e.g", "i.e", "fig", "no", "approx", "dept", "est", "inc", "ltd", "co",
	"vol", "pp", "al", "esp", "ceo", "phd",
]);

/** Characters that may close a sentence after its punctuation. Markdown
 *  emphasis markers count: "**Done.** Next" must cut after the space. */
const CLOSERS = /["'’”)}\]*_~`]/;

/** True when the dot at `index` belongs to an abbreviation or an initial. */
function isAbbreviationAt(text: string, index: number): boolean {
	const before = text
		.slice(Math.max(0, index - 24), index)
		.replace(/[*_`~([{]/g, "");
	const token = /([A-Za-z][A-Za-z.]*)$/.exec(before)?.[1]?.toLowerCase() ?? "";
	if (!token) return false;
	if (token.length === 1) return true; // an initial: "J. Smith"
	if (ABBREVIATIONS.has(token)) return true;
	return /^([a-z]\.)+[a-z]?$/.test(token); // "u.s", "e.g"
}

/** True when the punctuation char at `index` closes a sentence. */
function isSentenceEnd(text: string, index: number): boolean {
	const ch = text[index];
	if (ch !== "." && ch !== "!" && ch !== "?" && ch !== "…") return false;
	let j = index + 1;
	while (j < text.length) {
		const next = text[j]!;
		if (CLOSERS.test(next)) {
			j++;
			continue;
		}
		break;
	}
	const after = text[j];
	if (after === undefined) return false; // wait for what follows
	if (!/\s/.test(after)) return false;
	return ch !== "." || !isAbbreviationAt(text, index);
}

/**
 * Markdown → the words a voice should say. Block-level constructs that do
 * not survive speech (fenced code, images, display math, table rules) are
 * removed; inline constructs keep their content (bold, links, inline code).
 */
export function stripMarkdown(markdown: string): string {
	let text = markdown;

	// Fenced code blocks go entirely. Line-based so an unclosed fence at
	// the end of a streaming turn drops its tail instead of leaking it.
	const kept: string[] = [];
	let inFence = false;
	for (const line of text.split("\n")) {
		if (/^\s{0,3}(```|~~~)/.test(line)) {
			inFence = !inFence;
			continue;
		}
		if (!inFence) kept.push(line);
	}
	text = kept.join("\n");

	// Images carry no spoken content; links keep their label.
	text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
	text = text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
	text = text.replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1");
	text = text.replace(/\[\^\w+\]/g, " ");
	text = text.replace(/https?:\/\/\S+/g, " ");

	// Math is notation, not prose: reading "\\frac" is noise.
	text = text.replace(/\$\$[\s\S]*?\$\$/g, " ");
	text = text.replace(/\$[^$\n]*\$/g, " ");
	text = text.replace(/\\\[[\s\S]*?\\\]/g, " ");
	text = text.replace(/\\\([^)]*\\\)/g, " ");

	text = text.replace(/<\/?[a-z][^>]*>/gi, " ");

	// Table rules vanish; the remaining cells read as a comma list.
	text = text
		.split("\n")
		.filter((line) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(line) || !line.includes("-"))
		.join("\n");
	text = text.replace(/[^\S\n]*\|[^\S\n]*/g, ", ");
	text = text.replace(/(^|\n)[,\s]+/g, "$1").replace(/,\s*(?=\n|$)/g, "");

	text = text.replace(/^\s{0,3}#{1,6}\s+/gm, "");
	text = text.replace(/^\s{0,3}>\s?/gm, "");
	text = text.replace(/^\s{0,3}([-*+]|\d+[.)])\s+/gm, "");
	text = text.replace(/^\s*([-*_])\1{2,}\s*$/gm, "");
	text = text.replace(/[*_~`]+/g, "");

	text = text.replace(/&nbsp;/g, " ");
	text = text.replace(/&amp;/g, "&");
	text = text.replace(/&lt;/g, "<");
	text = text.replace(/&gt;/g, ">");
	text = text.replace(/&quot;/g, '"');
	text = text.replace(/&#39;/g, "'");
	text = text.replace(/&mdash;/g, "—");
	text = text.replace(/&ndash;/g, "–");
	text = text.replace(/&hellip;/g, "…");

	text = text.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, " ");

	return text
		.replace(/[ \t]+/g, " ")
		.replace(/ ?\n ?/g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

/** Split cleaned prose into speakable pieces: sentence ends, newlines, and
 *  an over-long sentence at a word boundary. */
export function splitSentences(text: string, maxChars = MAX_SPEECH_CHARS): string[] {
	const pieces: string[] = [];
	const push = (piece: string) => {
		const trimmed = piece.trim();
		if (trimmed) pieces.push(trimmed);
	};
	let start = 0;
	let i = 0;
	while (i < text.length) {
		const ch = text[i]!;
		if (ch === "\n") {
			push(text.slice(start, i));
			start = i + 1;
			i++;
			continue;
		}
		if (isSentenceEnd(text, i)) {
			let j = i + 1;
			while (j < text.length && CLOSERS.test(text[j]!)) j++;
			push(text.slice(start, j));
			start = j;
			i = j;
			continue;
		}
		i++;
	}
	push(text.slice(start));

	const out: string[] = [];
	for (const piece of pieces) {
		let rest = piece;
		while (rest.length > maxChars) {
			let cut = rest.lastIndexOf(" ", maxChars);
			if (cut <= 0) cut = maxChars;
			out.push(rest.slice(0, cut).trim());
			rest = rest.slice(cut).trim();
		}
		if (rest) out.push(rest);
	}
	return out.filter(Boolean);
}

/** Where the stream reader is: how much source has been spoken, and whether
 *  that point sits inside a fenced code block. */
export interface SpeakCursor {
	raw: number;
	fence: boolean;
}

/** The last safe cut (sentence or newline) at or after the cursor, or the
 *  cursor itself when the text ends mid-sentence. Fence lines are never
 *  cut points, and their content never reaches the queue. */
function safeCut(text: string, cursor: SpeakCursor): number {
	let cut = cursor.raw;
	let fence = cursor.fence;
	let lineStart = cursor.raw === 0 || text[cursor.raw - 1] === "\n";
	for (let i = cursor.raw; i < text.length; i++) {
		const ch = text[i]!;
		if (lineStart && (ch === "`" || ch === "~")) {
			const lineEnd = text.indexOf("\n", i);
			const end = lineEnd === -1 ? text.length : lineEnd;
			if (/^\s{0,3}(```|~~~)/.test(text.slice(i, end))) {
				fence = !fence;
				i = end;
				lineStart = true;
				if (!fence) cut = Math.min(end + 1, text.length);
				continue;
			}
		}
		if (ch === "\n") {
			if (!fence) cut = i + 1;
			lineStart = true;
			continue;
		}
		lineStart = false;
		if (fence) continue;
		if (isSentenceEnd(text, i)) {
			let j = i + 1;
			while (j < text.length && CLOSERS.test(text[j]!)) j++;
			cut = j;
			i = j - 1;
		}
	}
	return cut;
}

/**
 * Read the next speakable sentences from `text` at `cursor`. Each call
 * returns only material the cursor has not covered, so streamed deltas can
 * call it on every update. `flush` reads the tail (the turn is settled):
 * an incomplete last sentence and any open fence end there.
 */
export function takeSpeakable(
	text: string,
	cursor: SpeakCursor,
	flush = false,
): { sentences: string[]; cursor: SpeakCursor } {
	if (cursor.raw >= text.length) return { sentences: [], cursor };
	const end = flush ? text.length : safeCut(text, cursor);
	if (end <= cursor.raw) return { sentences: [], cursor };
	const slice = text.slice(cursor.raw, end);
	const sentences = splitSentences(stripMarkdown(slice));
	return { sentences, cursor: { raw: end, fence: fenceAt(text, end) } };
}

/** Fence state at an arbitrary offset — recomputed, so the cursor stays
 *  truthful even after a flush or a resumed stream. */
function fenceAt(text: string, index: number): boolean {
	let fence = false;
	for (const line of text.slice(0, index).split("\n")) {
		if (/^\s{0,3}(```|~~~)/.test(line)) fence = !fence;
	}
	return fence;
}
