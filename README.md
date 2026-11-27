<p align="center"><img src="docs/assets/connla-icon.png" width="128" alt="Connla"></p>

<p align="center"><img src="docs/assets/connla-banner.png" alt="Connla — a teacher with a memory."></p>

<p align="center">
  <a href="#what-makes-it-different">Features</a> ·
  <a href="#a-lesson">A lesson</a> ·
  <a href="#anki-export">Anki</a> ·
  <a href="#plugins">Plugins</a> ·
  <a href="#which-models">Models</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="docs/README.md">Documentation</a>
</p>

**Connla** teaches you one reasoning step at a time and remembers what you understood. It finds the edge of your understanding, plans a route to what you want to learn, and earns each step with a prediction or a question before building on it. Everything you cover lands in a knowledge graph you can revisit, extend, and turn into practice.

It runs on your machine. Your lessons, graph, library, and keys are local files. Models go through whichever provider you configure: an API key, a subscription CLI, or a local server.

<table>
  <tr>
    <td width="50%"><img src="docs/assets/connla-session-dark.png" alt="A teaching session: lesson prose, a TEACHING divider, and a prediction card"></td>
    <td width="50%"><img src="docs/assets/connla-session-light.png" alt="The same session in light mode"></td>
  </tr>
  <tr>
    <td align="center"><sub>Teaching session, dark</sub></td>
    <td align="center"><sub>Teaching session, light</sub></td>
  </tr>
</table>

## What makes it different

- **It checks what you actually understand.** Before teaching, Connla probes the places the lesson depends on. Your answers, your confidence, and your reasoning decide where it starts. If a step turns out to rest on something shaky, it goes back.
- **One reasoning step at a time.** Each explanation follows from something you already know. You predict first, then get the explanation, then check. The goal is for the answer to feel obviously true, not merely familiar.
- **Think out loud.** The thinking field is where the picture of your understanding comes from. Explain a guess, a doubt, a half-formed analogy. Connla reads the reasoning, not just the verdict.
- **Voice mode.** Turn it on and Connla reads the lesson aloud while you answer out loud. Speech runs locally through Kokoro, so a whole lesson can be hands-free without sending audio anywhere. Azure or Edge voices handle pronunciation audio.
- **A memory that compounds.** Propositions and the reasoning chains that connect them persist as a graph. Later sessions read it instead of starting over, and practice draws its problems from it.
- **Research and pictures while it teaches.** The teacher can send a background researcher after a question, diagram a process with Mermaid, draw a map of a campaign or a coastline, annotate one of your photos or a figure in your PDF, or build a small interactive demonstration. Lesson prose links the people, places, species, and texts you meet to Wikipedia, with the article card on hover, and can place an article's lead image in the lesson.
- **Anki, both ways.** Ask for a whole deck, or select a line and make a card for it. Audio, cloze, custom note types, and direct delivery through AnkiConnect.
- **A saved library.** Highlights, glossary entries, reading items, and queued cards stay linked to the session they came from.
- **Plugins.** Local plugins add question types, practice problems, submission views, and their own backend endpoints. The flashcards, coding-questions, drawing-pad, and rich-code-blocks plugins ship with the app.

## A lesson

You start with a goal: *"Teach me the geology of Provence."* Connla asks what you already know about limestone, faults, and the Messinian salinity crisis, and how confident you are. It plans a route from there. When you say the Rhône valley "looks like it was carved", it asks you to predict where the water went before it tells you. The prediction is wrong in an interesting way, so it repairs the misconception with a diagram and a map before moving on.

Halfway through, it sends a researcher after the age of the Valensole plateau, has a visual maker draw the cross-section you are both describing, and keeps teaching while those arrive. The propositions you accept become nodes in the graph. A week later, a practice session draws its questions from those nodes.

## Anki export

**A deck authored in the lesson.** Ask for one, for example *"Make me a deck on the causes of the French Revolution"* or *"Turn these five propositions into cloze cards."* The teacher chooses the deck name, note type, fields, templates, CSS, tags, and cloze deletions. It can synthesize pronunciation audio with Azure Speech (Edge TTS when Azure is not configured) or embed images and audio from files the session can read. The result is a standalone `.apkg` plus a rendered preview. No AnkiConnect needed.

**Cards from selected text.** Select a line in a lesson or question, then:

- **Translation.** Front: the selected text and its pronunciation audio. Back: the translation.
- **Explanation.** Front: the text. Back: a model-written explanation.

With [AnkiConnect](https://ankiweb.net/shared/info/2055492159) running, pick a deck and send the card straight over. Otherwise it waits in **Library → Cards**, where you can play it, send the queue, or download it as a deck.

## Plugins

Plugins are trusted local code: a folder under `plugins/` with its own package and manifest. They can add question panels, practice problems, submission views, sidebar pages, and server endpoints with access to the app's filesystem and network. They cannot read provider credentials.

The bundled set:

- **flashcards** — a Deck → Proposition → Cue review loop with FSRS scheduling.
- **coding-questions** — code questions with the learner's own editor.
- **drawing-pad** — sketch an answer instead of typing it.
- **rich-code-blocks** — interactive code blocks in lessons.
- **ui-showcase** — the reference plugin, if you want to see every surface at once.

Build your own from [`docs/plugin-authoring.md`](docs/plugin-authoring.md), the generated [`docs/plugin-api/`](docs/plugin-api/) reference, and [`examples/plugins/`](examples/plugins/). Core plugins are built automatically before `npm run dev` and `npm run build`.

## Which models

A lesson has a quality-critical voice (the teacher) and several throughput voices (research, diagrams, extraction). They do not need the same model. Connla exposes three slots — strong, cheap, vision — and per-role overrides.

The short version, from real lesson logs: **DeepSeek V4.1 Flash for the teacher**, because its cache-read price makes a long transcript nearly free and it writes clean instructional prose; **Xiaomi MiMo V2.6 Flash or Gemini 2.5 Flash-Lite for sub-agents**, because they cost a fraction of that and their work is checked by the teacher; **a vision model for the visual maker and PDF reader**. The full comparison, with real per-lesson costs and the reasoning behind each pick, is in [`docs/model-roles.md`](docs/model-roles.md).

## Get started

Builds are on the [releases page](https://github.com/bittanaycha/Connla/releases).

- **macOS (Apple Silicon):** download the DMG, drag Connla to Applications. The build is signed but not notarized, so the first launch asks you to confirm.
- **Windows and Linux:** the build configuration supports both; build from source with `npm run desktop:dist` on the target platform.

Then choose your models and start a session. You can use provider API keys, supported subscription connections, an installed [Claude Code CLI](docs/claude-code.md), or a [custom OpenAI-compatible endpoint](docs/custom-providers.md), including a local model server.

Optional services: dictation, pronunciation audio, and web search. For reliable card audio add an **Azure Speech** key and region in Settings → Providers → Keys; Edge TTS covers machines without it. Web research uses a Tavily, Brave, Exa, Firecrawl, or Ollama key in Settings → Providers → Search.

See [Getting started](docs/getting-started.md) for model setup, dictation, files, and notes imports, and [context, caching, and costs](docs/compaction-accounting.md) for cache behaviour.

## Your keys, your data

- **Your keys, your bill.** No subscription or markup. Billing depends on your provider, CLI, or local setup. The cost meter estimates known API prices.
- **Local storage.** Chats, graph, library, cards, settings, and keys live on your machine as inspectable files.
- **External services.** Models run through your providers. Web research, dictation, and speech contact external services. AnkiConnect stays local. Local storage does not mean offline processing.
- **Inspectable prompts.** System prompts are visible and editable in Settings.

## Development

```bash
npm ci
npm run plugins:setup
npm run dev        # http://localhost:3000
npm test           # fixtures and fake providers
npm run typecheck
npm run lint
```

The packaged app is built from the Next.js standalone output by `scripts/build-server.mjs`, then wrapped by `electron-builder`. `desktop:dist` notarizes on macOS; without Xcode or a notary profile, pass `--config.mac.icon=build/icon.icns --config.mac.notarize=false` (the config's `build/icon.icon` needs `actool`).

Updates come from this repository's GitHub Releases: the app checks `latest-mac.yml` and the zip asset. Publishing requires the DMG, the zip, both blockmaps, and `latest-mac.yml`.

More: [documentation index](docs/README.md), [development](docs/development.md), [architecture](docs/architecture.md), [keyboard shortcuts](docs/keyboard.md), [desktop builds and releases](docs/desktop-release.md).

## License and credit

[AGPL-3.0](LICENSE). Connla began from [LearnHarness](https://github.com/amosblomqvist/learnharness); its teaching engine, agents, knowledge graph, and desktop shell are that project's work under the same licence, and the git history preserves every commit. Connla's own contributions are the teaching surface, voice mode, selection tools, library, Anki path, plugins integration, and the printed-paper skin.

The startup plate is a public-domain 1904 illustration of Connla's Well.
