import { serveVoiceModel } from "@/src/server";

/** The renderer's remote model host (lib/kokoro-tts.ts): same-origin files
 *  backed by data/voice-model, downloaded once on first use. */
export async function GET(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
	const { path } = await ctx.params;
	return serveVoiceModel(path, request);
}
