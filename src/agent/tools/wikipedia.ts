import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { serverExecute } from "../tool-execute.ts";

/**
 * wikipedia: resolve a topic to its canonical article before linking it.
 * The teacher's links are rendered with the host's Wikipedia hover card,
 * so a wrong title is a dead link in the middle of a lesson. Search +
 * summary are the same public endpoints the link preview already uses;
 * no key, no HTML scrape.
 */

const wikipediaInput = Type.Object({
	query: Type.String({ minLength: 1, description: "Topic to resolve, in the learner's language or English" }),
	lang: Type.Optional(Type.String({ description: "Wikipedia language code (default en; use fr/de/it/cy for local topics)" })),
});

interface WikipediaHit {
	title: string;
	url: string;
	extract: string;
	thumbnail?: string;
}

const TIMEOUT_MS = 12_000;

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
	const controls = new AbortController();
	const timer = setTimeout(() => controls.abort(), TIMEOUT_MS);
	const abort = () => controls.abort();
	signal?.addEventListener("abort", abort, { once: true });
	try {
		const response = await fetch(url, {
			signal: controls.signal,
			headers: { "user-agent": "Connla/1.0 (lesson link resolver)" },
		});
		if (!response.ok) return null;
		return (await response.json()) as unknown;
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", abort);
	}
}

/** Strip the search API's <span class="searchmatch"> markup. */
const plain = (value: unknown): string => (typeof value === "string" ? value.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() : "");

export const wikipediaTool: AgentTool<typeof wikipediaInput> = {
	name: "wikipedia",
	label: "wikipedia",
	description:
		"Resolve a topic to its Wikipedia article before linking it in a lesson. Returns up to three canonical titles, URLs, a one-line extract, and an image URL when the article has one. " +
		"Use it whenever you are about to write a Wikipedia link and are not certain of the exact title, and to find a public-domain illustration for a place, species, person, or artefact. " +
		"Do not use it for every paragraph: links are for the learner's first encounter with a named thing.",
	parameters: wikipediaInput,
	execute: serverExecute("wikipedia", wikipediaInput, async ({ query, lang }): Promise<string> => {
		const code = (lang ?? "en").trim().toLowerCase().replace(/[^a-z-]/g, "") || "en";
		const search = await getJson(
			`https://${code}.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(query)}&limit=3`,
		);
		const pages = (search as { pages?: { key?: string; title?: string; description?: string; excerpt?: string }[] } | null)?.pages ?? [];
		if (pages.length === 0) return `No Wikipedia article found for "${query}" (${code}). Try a broader term, or do not link it.`;
		const hits: WikipediaHit[] = [];
		for (const page of pages.slice(0, 3)) {
			if (!page.key || !page.title) continue;
			const summary = (await getJson(`https://${code}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(page.key)}`)) as
				| { extract?: string; thumbnail?: { source?: string } }
				| null;
			hits.push({
				title: page.title,
				url: `https://${code}.wikipedia.org/wiki/${encodeURIComponent(page.key)}`,
				extract: plain(summary?.extract) || plain(page.excerpt) || plain(page.description),
				...(summary?.thumbnail?.source ? { thumbnail: summary.thumbnail.source } : {}),
			});
		}
		const lines = hits.map((hit, i) => {
			const parts = [`${i + 1}. ${hit.title} — ${hit.url}`];
			if (hit.extract) parts.push(`   ${hit.extract}`);
			if (hit.thumbnail) parts.push(`   image: ${hit.thumbnail}`);
			return parts.join("\n");
		});
		return `Wikipedia (${code}), top ${hits.length}:\n${lines.join("\n")}\n\nLink with [${hits[0]?.title ?? query}](${hits[0]?.url ?? ""}) — first mention only.`;
	}),
};
