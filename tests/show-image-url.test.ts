import assert from "node:assert/strict";
import { it } from "node:test";
import { remoteImageUrl } from "../src/agent/tools/show-image.ts";

it("accepts Wikimedia image hosts over https", () => {
	assert.equal(remoteImageUrl("https://upload.wikimedia.org/wikipedia/commons/a/ab/Fish.png").hostname, "upload.wikimedia.org");
	assert.equal(remoteImageUrl("https://en.wikipedia.org/img.png").hostname, "en.wikipedia.org");
	assert.equal(remoteImageUrl("https://fur.wikipedia.org/img.png").hostname, "fur.wikipedia.org");
});

it("rejects anything that is not a Wikimedia https image URL", () => {
	for (const bad of [
		"http://upload.wikimedia.org/x.png",
		"https://example.com/x.png",
		"https://upload.wikimedia.org.evil.test/x.png",
		"https://wikimedia.org@evil.test/x.png",
		"not a url",
	]) {
		assert.throws(() => remoteImageUrl(bad), /https|Wikimedia/, bad);
	}
});
