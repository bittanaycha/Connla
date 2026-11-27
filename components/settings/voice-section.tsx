"use client";

/**
 * SETTINGS → VOICE (hands-free wave, 2026-11-27; local voice wave, same
 * day): one switch and one voice, now a catalog rather than a language.
 *
 * The voice list is grouped by engine: Kokoro voices that run on this Mac
 * (no key, no network after the one download) and the cloud chain's
 * per-language voices (Azure when a key is present, Edge, then the Mac
 * voice). The stored triple — engine/language/voice — is what the chat's
 * queue resolves per sentence, so picking a local voice while the model
 * is still downloading keeps the cloud speaking until it is ready.
 *
 * The "Local voice" row is the only place that downloads or removes the
 * weights; it reads the same external store the queue does.
 */

import { useCallback, useEffect, useSyncExternalStore, useState } from "react";
import {
	resolveVoiceEngine,
	voiceChoiceId,
	voiceChoices,
	voiceSettingsFor,
	type VoiceSettings,
} from "@/src/core";
import { resolveVoice } from "@/components/voice/voice-provider";
import {
	ensureKokoro,
	isKokoroDownloaded,
	kokoroStatus,
	removeKokoro,
	subscribeKokoro,
} from "@/lib/kokoro-tts";
import { SettingsRow, ThinSelect, Toggle } from "./controls.tsx";

function statusText(status: ReturnType<typeof kokoroStatus>, downloaded: boolean): string {
	if (status.state === "loading") {
		return status.progress === null
			? "Downloading the voice…"
			: `Downloading ${status.progress}%${status.detail ? ` — ${status.detail}` : ""}`;
	}
	if (status.state === "ready") return "Ready on this device.";
	if (status.state === "error") return `Download failed: ${status.error ?? "unknown error"}`;
	if (downloaded) return "Ready on this device.";
	return "Not downloaded — one click, then offline.";
}

export function VoiceSection({
	voice,
	onSectionChange,
}: {
	voice: VoiceSettings | undefined;
	onSectionChange: (next: VoiceSettings) => void;
}) {
	const effective = resolveVoice(voice);
	const choices = voiceChoices();
	const local = resolveVoiceEngine(effective) === "local";
	const status = useSyncExternalStore(subscribeKokoro, kokoroStatus, kokoroStatus);
	const [downloaded, setDownloaded] = useState<boolean | null>(null);
	const [busy, setBusy] = useState(false);
	const [actionError, setActionError] = useState<string | null>(null);

	useEffect(() => {
		let live = true;
		void isKokoroDownloaded().then((ready) => {
			if (live) setDownloaded(ready);
		});
		return () => {
			live = false;
		};
	}, []);

	const download = useCallback(() => {
		setBusy(true);
		setActionError(null);
		void ensureKokoro()
			.then(() => setDownloaded(true))
			.catch((error: unknown) => {
				setActionError(error instanceof Error ? error.message : "The voice could not be downloaded.");
			})
			.finally(() => setBusy(false));
	}, []);

	const remove = useCallback(() => {
		setBusy(true);
		setActionError(null);
		void removeKokoro()
			.then(() => setDownloaded(false))
			.finally(() => setBusy(false));
	}, []);

	const working = busy || status.state === "loading";

	return (
		<>
			<SettingsRow
				label="Voice mode"
				hint="Speaks the teacher's turns, then listens. Say “next” to skip ahead, “ready” to reveal a check, and answer quizzes by voice."
				testid="row-voice-mode"
			>
				<Toggle
					label="Voice mode"
					checked={effective.enabled}
					onChange={(enabled) => onSectionChange({ ...voice, enabled })}
				/>
			</SettingsRow>
			<SettingsRow
				label="Teacher voice"
				hint="Local voices run on this Mac and need no key. Cloud voices use Azure when a key is present, otherwise Edge, then the Mac voice."
				testid="row-voice-language"
				dimmed={!effective.enabled}
			>
				<ThinSelect
					value={voiceChoiceId({ ...effective, voice: effective.voice ?? undefined })}
					ariaLabel="Teacher voice"
					testid="select-voice-language"
					disabled={!effective.enabled}
					onChange={(choiceId) => {
						const next = voiceSettingsFor(choiceId);
						if (next) onSectionChange({ ...voice, ...next });
					}}
				>
					<optgroup label="Local (Kokoro)">
						{choices
							.filter((choice) => choice.engine === "local")
							.map((choice) => (
								<option key={choice.id} value={choice.id}>
									{choice.label}
								</option>
							))}
					</optgroup>
					<optgroup label="Cloud">
						{choices
							.filter((choice) => choice.engine === "cloud")
							.map((choice) => (
								<option key={choice.id} value={choice.id}>
									{choice.label}
								</option>
							))}
					</optgroup>
				</ThinSelect>
			</SettingsRow>
			{local && (
				<SettingsRow
					label="Local voice"
					hint="Kokoro downloads once, then speaks offline. While it downloads, the cloud voice reads instead."
					testid="row-voice-local"
				>
					<div className="flex items-center gap-3">
						<span
							className="max-w-[22rem] text-right text-xs text-muted-foreground"
							data-testid="voice-local-status"
						>
							{statusText(status, downloaded === true)}
							{actionError ? ` ${actionError}` : ""}
						</span>
						{downloaded || status.state === "ready" ? (
							<button
								type="button"
								data-testid="voice-local-remove"
								disabled={working}
								onClick={remove}
								className="shrink-0 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:text-muted-foreground/40 disabled:no-underline"
							>
								Remove
							</button>
						) : (
							<button
								type="button"
								data-testid="voice-local-download"
								disabled={working}
								onClick={download}
								className="shrink-0 text-xs text-foreground underline-offset-2 hover:underline disabled:text-muted-foreground/40 disabled:no-underline"
							>
								{working ? "Downloading…" : "Download"}
							</button>
						)}
					</div>
				</SettingsRow>
			)}
		</>
	);
}
