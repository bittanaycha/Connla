import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime.js";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime.js";
import { Chat } from "../components/chat.tsx";
import { ActivityProvider } from "../components/activity-dock.tsx";
import { InteractionLayersProvider } from "../components/interaction-layers.tsx";
import { PluginsProvider } from "../components/plugins.tsx";
import { ServerEventsProvider } from "../components/server-events.tsx";
import { AppearanceProvider } from "../components/settings/appearance.tsx";
import { SettingsDialogProvider } from "../components/settings/settings-dialog.tsx";
import { SidebarProvider } from "../components/sidebar.tsx";
import type { LhMessage } from "../src/core/native-messages.ts";

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const message = (id: string, role: "user" | "assistant", text: string): LhMessage => ({
	id, role, content: [{ type: "text", text }], timestamp: 1, api: "openai-completions", provider: "fixture", model: "fixture", stopReason: "stop", usage,
});

function render(initialMessages: LhMessage[]) {
	const router = { bfcacheId: "fixture", back() {}, forward() {}, refresh() {}, hmrRefresh() {}, push() {}, replace() {}, async prefetch() {} };
	// `next dev` server-renders every chat page with React's development build,
	// which seals each useRef object (Object.seal). A property assigned to a ref
	// afterwards throws "object is not extensible" and the page returns 500.
	// Production builds skip the seal, so only dev broke.
	return renderToString(
		<AppRouterContext.Provider value={router}>
		<PathnameContext.Provider value="/chat/chat_dev_render">
		<ServerEventsProvider>
			<PluginsProvider>
				<AppearanceProvider initialAppearance={undefined}>
					<SidebarProvider>
						<ActivityProvider>
							<InteractionLayersProvider>
								<SettingsDialogProvider>
									<Chat chatId="chat_dev_render" title="Dev render" kind="teach" initialMessages={initialMessages} initialConfigured={false} />
								</SettingsDialogProvider>
							</InteractionLayersProvider>
						</ActivityProvider>
					</SidebarProvider>
				</AppearanceProvider>
			</PluginsProvider>
		</ServerEventsProvider>
		</PathnameContext.Provider>
		</AppRouterContext.Provider>,
	);
}

describe("chat server render (React development build)", () => {
	it("renders an empty teaching chat without throwing", () => {
		assert.match(render([]), /Dev render/);
	});

	it("tags the learner row and the tutor prose for the selection popup", () => {
		const html = render([message("u1", "user", "What is a palimpsest?"), message("a1", "assistant", "A manuscript written over.")]);
		assert.equal((html.match(/data-highlightable/g) ?? []).length, 2);
		assert.match(html, /data-message-id="u1"/);
	});
});
