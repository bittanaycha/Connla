# Choosing models

Connla uses three model slots, each with a different job. You can set them independently in **Settings → Agent → Models**, and override any individual role.

| Slot | Roles | What it does |
| --- | --- | --- |
| **strong** | prober, teacher | Plans the lesson, probes understanding, writes the teaching prose. Runs every turn of a conversation. |
| **cheap** | researcher, demo-builder, extractor, auditor | Background jobs: web research, HTML demos, graph extraction, transcript audits. |
| **vision** | visual-maker, PDF-reader | Looks at images: renders its own SVG to check it, reads figures out of PDF pages. |

Two properties matter more than benchmark scores:

1. **Cache-read price.** A lesson resends the transcript every turn. After the first turn most of the input is a cached prefix, so the cache-read rate dominates the bill. DeepSeek's is $0.006 per million tokens; most providers charge 10–30× that.
2. **Output price.** Teaching is output-heavy relative to research. A teacher that writes well but costs $3–9 per million output tokens will cost more than the lesson is worth.

## Recommended setup

| Slot | Model | Input / output / cache-read ($ per 1M) | Why |
| --- | --- | --- | --- |
| strong | **DeepSeek V4.1 Flash** | 0.30 / 1.20 / 0.006 | The cheapest long-context teacher that still writes plain, well-structured prose. A 200-message lesson stays under a dollar. |
| cheap | **Xiaomi MiMo V2.6 Flash** | 0.14 / 0.28 / 0.003 | Less than half the input price and a quarter of the output price of DeepSeek, with vision included. Sub-agent output is checked by the teacher, so small errors are cheap to absorb. |
| vision | **Xiaomi MiMo V2.6 Flash** | 0.14 / 0.28 / 0.003 | The visual maker and PDF reader need to see an image and describe it; they do not need a frontier model. |

If you want one provider for everything, DeepSeek V4.1 Flash in all three slots is coherent and still cheap. Its weak point is that it is text-strong rather than image-strong; the visual maker will describe renders less precisely than a vision-first model.

### Alternatives worth trying

- **Teacher, cheaper output: Claude Haiku 5.5** (0.10 / 0.50 / 0.010). Input and output are cheaper than DeepSeek; cache reads are 1.7× more. On output-heavy lessons with short transcripts it wins; on a 230-message Welsh lesson with 7.4M cached tokens it loses.
- **Teacher, more capable: Xiaomi MiMo V2.6 Pro** (0.43 / 0.87 / 0.004). A larger writer at a modest premium. Use it when lessons feel thin rather than when they are wrong.
- **Research: Gemini 2.5 Flash-Lite** (0.10 / 0.40 / 0.010). A 1M context and good extraction from long pages; the researcher reads more than it writes. Its cache reads are more expensive, so it suits one-shot jobs better than the teacher slot.
- **Vision: Gemini 2.5 Flash-Lite** or **Claude Haiku 5.5**. Gemini reads diagrams and PDF pages well; Haiku is the better describer when the visual maker needs a precise critique of its own render.

Avoid using a *thinking-maximal* model in the cheap slot. The background jobs are latency-sensitive and their output is bounded; reasoning tokens there are pure cost.

## What the real logs say

From the owner's first eleven lessons (all DeepSeek V4.1 Flash): **$1.50 total**, median lesson $0.085, the longest (230 messages, Welsh grammar) **$0.607** — 8.53M tokens, of which 7.45M were cache reads. The largest single line was the cached transcript, which is exactly why cache-read price is the first column above.

Background jobs: 38 research runs, 7 of them ending in `error` (18%). The errors were provider timeouts and one malformed brief, not model-capability failures. If your provider is flaky, retries cost more than the model difference; prefer a reliable endpoint over a marginally cheaper one. Research totals were 2.23M input, 15.87M cache reads, and 466k output — roughly $1.33 at DeepSeek prices, so research is not free relative to teaching, but it is bounded.

## Thinking levels

Set **high** thinking for the strong slot and **low** for the others. The teacher's planning and repair steps benefit from thinking; the researcher and extractor mostly need to follow a schema. A teacher on `medium` with a good transcript is usually better than a teacher on `high` with a thin one.

## Settings that matter more than the model

- The teaching prompt fragments are per-agent and editable in Settings → Agent → Prompts. The owner's lessons improved most when the question principles and prediction requirements were tightened, not when the model changed.
- The practice allowlist is deliberately small: a practice turn that can browse the web stops being practice.
- The demo builder keeps a 24-call ceiling. After the 0.7.0 merge the researcher runs until it writes a brief, so research cost tracks how many facets it decides to chase; keep its slot on the cheap model.
