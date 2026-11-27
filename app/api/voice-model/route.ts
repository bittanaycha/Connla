import { removeVoiceModel, voiceModelDownloaded } from "@/src/server";

/** Whether the local voice weights are already on disk. */
export async function GET() {
	return Response.json({ downloaded: voiceModelDownloaded() });
}

/** Forget the weights; the next enable downloads them again. */
export async function DELETE() {
	await removeVoiceModel();
	return Response.json({ ok: true });
}
