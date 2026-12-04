import type { CapturedSelection } from "./selection-text";

/**
 * The shell's selection popup cannot run Cite or Ask itself: the citation
 * editor and the side-thread anchor belong to the chat that renders the
 * transcript. It asks over a window event instead, and the chat marks the
 * request handled. Dispatch is synchronous, so the popup knows whether to
 * close in the same click.
 */
export const SELECTION_CITE_REQUEST = "lh:selection-cite";
export const SELECTION_ASK_REQUEST = "lh:selection-ask";

export interface SelectionRequestDetail {
	capture: CapturedSelection;
	handled: boolean;
}

export function requestSelectionAction(name: string, capture: CapturedSelection): boolean {
	if (typeof window === "undefined") return false;
	const detail: SelectionRequestDetail = { capture, handled: false };
	window.dispatchEvent(new CustomEvent<SelectionRequestDetail>(name, { detail }));
	return detail.handled;
}
