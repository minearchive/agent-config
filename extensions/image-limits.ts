/**
 * Image Limits Extension
 *
 * Pi stores the provider/model image limits (`inputLimits.images.maxPerMessage`
 * and `maxPerRequest`) in its model catalog but, as of 1.3.0, does not enforce
 * them (docs/models.md: "Pi does not yet rewrite or reject history based on
 * them"). This extension enforces them:
 *
 *   1. `input`   - drops images beyond the per-message limit before the prompt
 *                  becomes a message.
 *   2. `context` - drops the oldest images beyond the per-request limit before
 *                  every provider request (history images count too, and the
 *                  provider resends every image block on each call).
 *
 * Resolution order for a limit:
 *   1. `model.inputLimits.images` from Pi's catalog (most precise)
 *   2. `MODEL_LIMITS` below (per-provider, per-model overrides)
 *   3. `PROVIDER_LIMITS` below (researched from provider docs)
 *   4. `FAMILY_LIMITS` for aggregators/proxies (matched against the model id)
 *   5. `DEFAULT_LIMIT` (conservative)
 *
 * Env overrides (applied last, to every model):
 *   PI_MAX_IMAGES_PER_MESSAGE=20
 *   PI_MAX_IMAGES_PER_REQUEST=100
 *
 * Limits are numbers of images, not bytes. Resize limits are handled by Pi.
 */

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

type ImageLimit = {
	maxPerMessage?: number;
	maxPerRequest?: number;
};

type AnyModel = {
	provider?: string;
	id?: string;
	inputLimits?: { images?: ImageLimit };
};

/** Documented as unlimited / intentionally not capped. */
const UNLIMITED: ImageLimit = {};

/**
 * Per-provider hard limits.
 *
 * `undefined` means "no published image-count limit" (or the provider is a
 * passthrough aggregator); `FAMILY_LIMITS` / `DEFAULT_LIMIT` apply instead.
 * A provider-level value is only a fallback: Pi's per-model catalog entries
 * take precedence when they define the same field.
 *
 * Researched 2026-11 from the providers' own docs; catalog values from
 * @earendil-works/pi-ai 1.3.0 (dist/providers/data/*.json).
 */
const PROVIDER_LIMITS: Record<string, ImageLimit | undefined> = {
	// Anthropic: 100 images/request for 200k-context models, 600 for the rest.
	// Catalog overrides per model (100 for Haiku 4.5 / Sonnet 4.5 / Opus 4.5,
	// 600 for Fable 5, Haiku 5.5, Opus 4.6+, Sonnet 4.6+).
	anthropic: { maxPerRequest: 100 },

	// OpenAI vision docs: up to 1,500 images per request.
	openai: { maxPerRequest: 1500 },
	// Codex uses the OpenAI backend; assumed to share the same limit.
	"openai-codex": { maxPerRequest: 1500 },

	// Gemini API docs and Pi catalog: 3,600 images per request.
	google: { maxPerRequest: 3600 },
	// Pi's google-vertex catalog contains Gemini models only.
	"google-vertex": { maxPerRequest: 3600 },

	// Bedrock Converse: 20 images per message (Pi catalog). Use the
	// conservative Anthropic API request cap for long histories.
	"amazon-bedrock": { maxPerMessage: 20, maxPerRequest: 100 },

	// Mistral docs FAQ: "The maximum number images per request via API is 8."
	// That applies to Mistral's own vision models. The third-party DeepSeek V4.1
	// Flash model hosted by Mistral rejects requests over 20 images with
	// "Total number of images exceeds the maximum allowed of 20" (code 3051).
	// The per-model override below raises it to 20.
	mistral: { maxPerRequest: 8 },

	// Groq: qwen3.8-27b = 3/request, muse-spark-open = 5/request.
	// Use the strictest so prompts also work on qwen.
	groq: { maxPerRequest: 3 },

	// Cerebras: 2/request on the free trial, 10 on Pay as You Go.
	// Conservative for the paid tier; lower it via env if on the free trial.
	cerebras: { maxPerRequest: 10 },

	// DeepSeek vision docs: 600 images per request.
	deepseek: { maxPerRequest: 600 },

	// Fireworks docs: 120 images maximum per request, including images from
	// earlier messages in the conversation.
	fireworks: { maxPerRequest: 120 },

	// Baseten docs: 8-256 per request depending on the model. 8 is the
	// documented minimum, so it is safe for every model.
	baseten: { maxPerRequest: 8 },

	// Alibaba Model Studio: 250 images per request when sent as base64
	// (80 for Qwen4-Max). Pi sends base64 data URLs.
	"qwen-token-plan": { maxPerRequest: 250 },
	"qwen-token-plan-cn": { maxPerRequest: 250 },
	"qwen-token-plan-individual": { maxPerRequest: 250 },

	// xAI docs: "Maximum number of images: No limit" (20 MiB per image).
	xai: UNLIMITED,

	// No published image-count limit (researched 2026-11). Aggregators are
	// passthroughs, so the upstream model family decides.
	"ant-ling": undefined, // no image-capable chat models in the catalog
	radius: undefined, // passthrough gateway
	typesafe: undefined, // classifier models, not chat
	nvidia: undefined, // per-model NIM limits not published
	"github-copilot": undefined, // passthrough (Claude/GPT/Gemini upstream)
	openrouter: undefined, // passthrough
	"vercel-ai-gateway": undefined, // passthrough
	zai: undefined, // GLM vision: no count limit published
	"zai-coding-cn": undefined,
	minimax: undefined, // no count limit published
	"minimax-cn": undefined,
	moonshotai: undefined, // Kimi vision: no count limit published
	"moonshotai-cn": undefined,
	huggingface: undefined, // varies by inference provider
	together: undefined, // no count limit published
	opencode: undefined, // passthrough
	"opencode-go": undefined, // passthrough
	"kimi-coding": undefined,
	meta: undefined, // no count limit published
	"cloudflare-workers-ai": undefined, // per-model, not published
	"cloudflare-ai-gateway": undefined, // passthrough
	azure: undefined, // family match (OpenAI 1500, DeepSeek 600, ...)
	xiaomi: undefined,
	"xiaomi-token-plan-cn": undefined,
	"xiaomi-token-plan-ams": undefined,
	"xiaomi-token-plan-sgp": undefined,
};

/**
 * Per-provider model overrides for providers that publish different limits per
 * model. Matched against `model.id` before the provider default.
 */
const MODEL_LIMITS: Record<string, Array<[RegExp, ImageLimit]>> = {
	// Mistral hosts DeepSeek V4.1 Flash, which allows 20 images per request;
	// Mistral's own vision models allow 8.
	mistral: [[/deepseek/i, { maxPerRequest: 20 }]],
	// Baseten docs: DeepSeek 64, Kimi K3 96, Nemotron 96, GLM 5.3 64,
	// GLM 5.3 Flash 256, Muse Spark 8.
	baseten: [
		[/glm.*flash/i, { maxPerRequest: 256 }],
		[/kimi/i, { maxPerRequest: 96 }],
		[/nemotron/i, { maxPerRequest: 96 }],
		[/deepseek/i, { maxPerRequest: 64 }],
		[/glm/i, { maxPerRequest: 64 }],
	],
	// Groq docs: qwen3.8-27b 3, muse-spark-open 5.
	groq: [[/muse-spark/i, { maxPerRequest: 5 }]],
	// Alibaba: Qwen4-Max accepts 80 base64 images, other Qwen models 250.
	"qwen-token-plan": [[/qwen4-max/i, { maxPerRequest: 80 }]],
	"qwen-token-plan-cn": [[/qwen4-max/i, { maxPerRequest: 80 }]],
	"qwen-token-plan-individual": [[/qwen4-max/i, { maxPerRequest: 80 }]],
};

/**
 * Model-id family fallbacks, mainly for aggregators whose upstream limits are
 * the real limit (OpenRouter, Vercel AI Gateway, Copilot, OpenCode, Radius,
 * Cloudflare AI Gateway, Azure Foundry, ...).
 *
 * Claude is capped at the conservative API limit (100) because the catalog
 * entry for an aggregator does not know whether the upstream model has a
 * 200k or 1M context window.
 */
const FAMILY_LIMITS: Array<[RegExp, ImageLimit]> = [
	[/claude/i, { maxPerRequest: 100 }],
	[/(^|[/:_-])gpt-|(^|[/:_-])o[1-4](-|$)/i, { maxPerRequest: 1500 }],
	[/gemini/i, { maxPerRequest: 3600 }],
	[/qwen|qvq/i, { maxPerRequest: 250 }],
	[/deepseek/i, { maxPerRequest: 600 }],
	[/mistral|pixtral|ministral|devstral/i, { maxPerRequest: 8 }],
	[/llama-?4/i, { maxPerMessage: 20 }],
];

/** Conservative fallback for providers with no published number. */
const DEFAULT_LIMIT: ImageLimit = { maxPerRequest: 20 };

const OMITTED = "[image omitted: the provider image limit for this request was reached]";

function envInt(name: string): number | undefined {
	const raw = process.env[name];
	if (!raw) return undefined;
	const value = Number(raw);
	return Number.isFinite(value) && value >= 0 ? Math.floor(value) : undefined;
}

export function resolveImageLimit(model: AnyModel | undefined): ImageLimit {
	const catalog = model?.inputLimits?.images;
	const provider = model?.provider ?? "";
	const id = model?.id ?? "";

	const providerLimit = Object.prototype.hasOwnProperty.call(PROVIDER_LIMITS, provider)
		? PROVIDER_LIMITS[provider]
		: undefined;

	const modelLimit = MODEL_LIMITS[provider]?.find(([pattern]) => pattern.test(id))?.[1];

	let fallback: ImageLimit;
	if (modelLimit !== undefined) {
		fallback = modelLimit;
	} else if (providerLimit !== undefined) {
		fallback = providerLimit;
	} else {
		fallback = FAMILY_LIMITS.find(([pattern]) => pattern.test(id))?.[1] ?? DEFAULT_LIMIT;
	}

	const resolved: ImageLimit = {
		maxPerMessage: catalog?.maxPerMessage ?? fallback.maxPerMessage,
		maxPerRequest: catalog?.maxPerRequest ?? fallback.maxPerRequest,
	};

	const envPerMessage = envInt("PI_MAX_IMAGES_PER_MESSAGE");
	const envPerRequest = envInt("PI_MAX_IMAGES_PER_REQUEST");
	if (envPerMessage !== undefined) resolved.maxPerMessage = envPerMessage;
	if (envPerRequest !== undefined) resolved.maxPerRequest = envPerRequest;

	return resolved;
}

/**
 * Replace images beyond the limits with text blocks, keeping the newest
 * images (newest message first, newest block first inside a message).
 * Returns new message objects and never mutates the session transcript.
 */
export function capMessageImages(
	messages: AgentMessage[],
	limit: ImageLimit,
): { messages: AgentMessage[]; dropped: number } {
	if (limit.maxPerMessage === undefined && limit.maxPerRequest === undefined) {
		return { messages, dropped: 0 };
	}

	let keptTotal = 0;
	let dropped = 0;
	const output = messages.slice();

	for (let i = output.length - 1; i >= 0; i--) {
		const message = output[i] as { content?: unknown };
		if (!Array.isArray(message.content)) continue;

		let keptInMessage = 0;
		let changed = false;
		const content = message.content.slice();

		for (let j = content.length - 1; j >= 0; j--) {
			const block = content[j] as { type?: string } | null;
			if (block?.type !== "image") continue;

			const messageOk =
				limit.maxPerMessage === undefined || keptInMessage < limit.maxPerMessage;
			const requestOk = limit.maxPerRequest === undefined || keptTotal < limit.maxPerRequest;

			if (messageOk && requestOk) {
				keptInMessage++;
				keptTotal++;
			} else {
				content[j] = { type: "text", text: OMITTED };
				changed = true;
				dropped++;
			}
		}

		if (changed) {
			output[i] = { ...(message as object), content } as AgentMessage;
		}
	}

	return { messages: output, dropped };
}

function describe(limit: ImageLimit): string {
	if (limit.maxPerMessage === undefined && limit.maxPerRequest === undefined) {
		return "no limit";
	}
	const parts: string[] = [];
	if (limit.maxPerMessage !== undefined) parts.push(`per message: ${limit.maxPerMessage}`);
	if (limit.maxPerRequest !== undefined) parts.push(`per request: ${limit.maxPerRequest}`);
	return parts.join(", ");
}

export default function (pi: ExtensionAPI) {
	// Cap images attached to one new prompt before it becomes a message.
	pi.on("input", async (event, ctx) => {
		const limit = resolveImageLimit(ctx.model as AnyModel | undefined);
		// A single message can never be allowed to exceed the request limit.
		const max = limit.maxPerMessage ?? limit.maxPerRequest;
		const images = event.images ?? [];
		if (max === undefined || images.length <= max) return { action: "continue" };

		const kept = images.slice(0, max);
		if (ctx.hasUI) {
			ctx.ui.notify(
				`画像は1メッセージ最大 ${max} 枚です。超過した ${images.length - max} 枚を破棄しました。`,
				"warning",
			);
		}
		return { action: "transform", text: event.text, images: kept };
	});

	// Enforce limits across the whole request (history + tool-result images).
	pi.on("context", async (event, ctx) => {
		const limit = resolveImageLimit(ctx.model as AnyModel | undefined);
		const { messages, dropped } = capMessageImages(event.messages, limit);
		return dropped > 0 ? { messages } : undefined;
	});

	pi.registerCommand("image-limits", {
		description: "Show the image limits enforced for the current model",
		handler: async (_args, ctx: ExtensionContext) => {
			const model = ctx.model as AnyModel | undefined;
			const limit = resolveImageLimit(model);
			ctx.ui.notify(
				`${model?.provider ?? "?"}/${model?.id ?? "?"}: ${describe(limit)}`,
				"info",
			);
		},
	});
}
