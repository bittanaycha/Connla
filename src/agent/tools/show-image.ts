import { Type } from "typebox";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { serverExecute, type ImageFileResult } from "../tool-execute.ts";
import { learnerImageFromBytes, loadLearnerImage } from "./learner-image.ts";
import { MAX_LEARNER_IMAGE_BYTES } from "./learner-image-dimensions.ts";
import type { ShowImageDetails } from "../../core/contracts.ts";
import type { ChatStore } from "../../core/ports.ts";

/**
 * show_image (issue #363): put one of the learner's image files into the
 * lesson as-is — the instant, model-free twin of `visual` with an image.
 * Teacher only, always on like the learner-filesystem set.
 *
 * The picture lands in the record only (`details` → the tool part's
 * output → ImageCard). The teacher's result is ONE text line (owner
 * decision): the image is never re-sent on later turns; read is how the
 * teacher looks at it.
 */

const showImageInput = Type.Object({
	path: Type.Optional(Type.String({ minLength: 1, description: "Path to the learner's image file (relative or absolute)" })),
	url: Type.Optional(Type.String({ minLength: 1, description: "https URL of a Wikimedia image (upload.wikimedia.org or *.wikipedia.org)" })),
	caption: Type.Optional(Type.String({ description: "One short line shown under the image" })),
});

/** The online-image surface is deliberately narrow: only Wikimedia's image
 *  hosts, so a lesson can use an article's lead image without turning the
 *  teacher into a general web fetcher. */
const REMOTE_IMAGE_HOSTS = /(^|\.)(wikimedia\.org|wikipedia\.org)$/i;

export function remoteImageUrl(raw: string): URL {
	let url: URL;
	try { url = new URL(raw); } catch { throw new Error("url must be an absolute https URL"); }
	if (url.protocol !== "https:") throw new Error("url must use https");
	if (!REMOTE_IMAGE_HOSTS.test(url.hostname)) throw new Error("only Wikimedia image hosts are supported (upload.wikimedia.org, *.wikipedia.org)");
	return url;
}

async function fetchRemoteImage(raw: string, signal?: AbortSignal): Promise<{ bytes: Uint8Array; url: URL }> {
	const url = remoteImageUrl(raw);
	const timeout = AbortSignal.timeout(15_000);
	const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
	const response = await fetch(url, { signal: combined, redirect: "error", headers: { "user-agent": "Connla/1.0 (lesson illustration)" } });
	if (!response.ok) throw new Error(`image fetch failed (${response.status})`);
	const type = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
	if (!type.startsWith("image/")) throw new Error(`not an image (${type || "unknown type"})`);
	const declared = Number(response.headers.get("content-length") ?? 0);
	if (declared > MAX_LEARNER_IMAGE_BYTES) throw new Error("image exceeds 25 MiB");
	const bytes = new Uint8Array(await response.arrayBuffer());
	if (bytes.byteLength > MAX_LEARNER_IMAGE_BYTES) throw new Error("image exceeds 25 MiB");
	return { bytes, url };
}

export function createShowImageTool(ctx: { chatId: string; chatStore: Pick<ChatStore, "saveImageSnapshot"> }): AgentTool<typeof showImageInput> {
	return {
		name: "show_image",
		label: "show_image",
		description:
			"Show an image in the lesson as-is, with an optional caption: either one of the learner's image files (path) or a Wikimedia image (url, https only — an article's lead image from upload.wikimedia.org). " +
			"Instant. The result only confirms what was shown — the image is not sent back to you; use read to look at it. " +
			"To draw marks on the image, call visual with its path instead. Visual results display automatically: do not repeat a newly delivered result. " +
			"Show a picture again only when resurfacing it meaningfully helps the current explanation. Local paths follow File access settings; use ls to discover allowed folders.",
		parameters: showImageInput,
		execute: serverExecute("show_image", showImageInput, async ({ path, url, caption }, { signal }): Promise<ImageFileResult> => {
			if (!!path === !!url) throw new Error("provide exactly one of path or url");
			const image = url
				? await fetchRemoteImage(url, signal).then(async ({ bytes, url: source }) =>
					learnerImageFromBytes(bytes, source.toString(), signal))
				: await loadLearnerImage(path!, signal);
			ctx.chatStore.saveImageSnapshot(ctx.chatId, image.snapshotId, image);
			const trimmed = caption?.trim();
			const details: ShowImageDetails = {
				path: image.path,
				...(trimmed ? { caption: trimmed } : {}),
				mimeType: image.mimeType,
				snapshotId: image.snapshotId,
				width: image.width,
				height: image.height,
			};
			return { text: `Shown to the learner: ${image.path} (${image.width}×${image.height}).`, details };
		}),
	};
}
