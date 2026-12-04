import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseHTML } from "linkedom";
import { requestSelectionAction, SELECTION_ASK_REQUEST, type SelectionRequestDetail } from "../components/selection-request.ts";
import type { CapturedSelection } from "../components/selection-text.ts";

// The bridge runs in the browser, where the shell dispatches on `window`.
const { window } = parseHTML("<html><body></body></html>");
(globalThis as Record<string, unknown>).window = window;
(globalThis as Record<string, unknown>).CustomEvent = window.CustomEvent;

const capture = { messageId: "m", range: {} as Range, selector: { text: "x", start: 0, end: 1, prefix: "", suffix: "" } } satisfies CapturedSelection;

describe("requestSelectionAction", () => {
	it("reports unhandled when no session is mounted to answer", () => {
		assert.equal(requestSelectionAction(SELECTION_ASK_REQUEST, capture), false);
	});

	it("reports handled when the session takes the capture", () => {
		const listener = (event: Event) => {
			const detail = (event as CustomEvent<SelectionRequestDetail>).detail;
			assert.equal(detail.capture, capture);
			detail.handled = true;
		};
		window.addEventListener(SELECTION_ASK_REQUEST, listener);
		try {
			assert.equal(requestSelectionAction(SELECTION_ASK_REQUEST, capture), true);
		} finally {
			window.removeEventListener(SELECTION_ASK_REQUEST, listener);
		}
	});
});
