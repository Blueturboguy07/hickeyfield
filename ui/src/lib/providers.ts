/**
 * What the UI knows about providers, and the rules that decide whether the app
 * can actually generate anything.
 *
 * The catalogue here is a *fallback*. `provider_info()` on the Rust side is the
 * source of truth once it answers; this table exists so the same screens render
 * in a plain browser, and so a Rust build that predates the command still shows
 * something useful instead of an empty list.
 */

export interface ProviderInfo {
  slug: string;
  displayName: string;
  needsKey: boolean;
  needsSecret: boolean;
  /** Where the user goes to create a key. Empty for keyless providers. */
  keyUrl: string;
  /** Conventional environment variable names, used by the .env importer. */
  envNames: string[];
  /** One line on what this key unlocks. */
  blurb: string;
}

/**
 * fal is the recommended starting point and the rest are genuinely optional:
 * most of the model roster has a fal route, so one key turns the catalogue on.
 * The onboarding screen keys off this constant rather than hardcoding a slug in
 * markup.
 */
export const PRIMARY_PROVIDER = "fal";

/** Needs no key. Presented apart from the paid providers. */
export const LOCAL_PROVIDER = "local";

/**
 * Can Hickeyfield make something through this provider today? The same list as
 * `ProviderId::has_adapter` in crates/hickeyfield-core/src/provider.rs. A key of
 * any other provider can be stored and tested, but no generation goes through it.
 */
export const canGenerate = (slug: string): boolean =>
  slug === PRIMARY_PROVIDER || slug === "higgsfield";

/** What a key does today, where that is less than its owner expects. */
export const keyLimit = (slug: string): string | null =>
  slug === PRIMARY_PROVIDER
    ? null
    : canGenerate(slug)
      ? "Works only for models that show higgsfield in the model list. All others need a fal key."
      : "Hickeyfield cannot make anything with this key today. Add a fal key.";

/** The providers that take a key: fal first, then the others that work today. */
export function keyedProviders(catalog: ProviderInfo[]): ProviderInfo[] {
  const rank = (p: ProviderInfo) =>
    p.slug === PRIMARY_PROVIDER ? 0 : canGenerate(p.slug) ? 1 : 2;
  return catalog
    .filter((p) => p.needsKey || p.needsSecret)
    .sort((a, b) => rank(a) - rank(b));
}

export const PROVIDER_CATALOG: ProviderInfo[] = [
  {
    slug: "fal",
    displayName: "fal.ai",
    needsKey: true,
    needsSecret: false,
    keyUrl: "https://fal.ai/dashboard/keys",
    envNames: ["FAL_KEY", "FAL_API_KEY"],
    blurb:
      "The backbone. Most of the roster routes through fal — Kling, Seedance, Wan, FLUX, Seedream and more.",
  },
  {
    slug: "vaig",
    displayName: "Vercel AI Gateway",
    needsKey: true,
    needsSecret: false,
    keyUrl: "https://vercel.com/dashboard/ai-gateway",
    envNames: ["AI_GATEWAY_API_KEY", "VERCEL_AI_GATEWAY_API_KEY"],
    blurb: "One key that fans out to several hosted models, billed by Vercel.",
  },
  {
    slug: "google",
    displayName: "Google",
    needsKey: true,
    needsSecret: false,
    keyUrl: "https://aistudio.google.com/apikey",
    envNames: [
      "GEMINI_API_KEY",
      "GOOGLE_API_KEY",
      "GOOGLE_GENERATIVE_AI_API_KEY",
    ],
    blurb: "Veo video and the Gemini image models, direct rather than resold.",
  },
  {
    slug: "openai",
    displayName: "OpenAI",
    needsKey: true,
    needsSecret: false,
    keyUrl: "https://platform.openai.com/api-keys",
    envNames: ["OPENAI_API_KEY"],
    blurb: "GPT image generation and the prompt enhancer.",
  },
  {
    slug: "xai",
    displayName: "xAI",
    needsKey: true,
    needsSecret: false,
    keyUrl: "https://console.x.ai",
    envNames: ["XAI_API_KEY", "GROK_API_KEY"],
    blurb: "Grok image generation.",
  },
  {
    slug: "bfl",
    displayName: "Black Forest Labs",
    needsKey: true,
    needsSecret: false,
    keyUrl: "https://dashboard.bfl.ai",
    envNames: ["BFL_API_KEY", "BFL_KEY"],
    blurb: "FLUX straight from the lab that trains it.",
  },
  {
    slug: "recraft",
    displayName: "Recraft",
    needsKey: true,
    needsSecret: false,
    keyUrl: "https://www.recraft.ai/profile/api",
    envNames: ["RECRAFT_API_KEY", "RECRAFT_TOKEN"],
    blurb: "Vector-aware brand and layout stills.",
  },
  {
    slug: "higgsfield",
    displayName: "Higgsfield",
    needsKey: true,
    needsSecret: true,
    keyUrl: "https://cloud.higgsfield.ai/settings/api-keys",
    envNames: ["HIGGSFIELD_API_KEY", "HIGGSFIELD_KEY"],
    blurb:
      "The only route to the literal Soul and DoP presets. Issues a key and a separate secret.",
  },
  {
    slug: LOCAL_PROVIDER,
    displayName: "Local",
    needsKey: false,
    needsSecret: false,
    keyUrl: "",
    envNames: [],
    blurb:
      "Hickeyfield finds ComfyUI and Ollama on this computer, but it cannot make pictures or videos with them today.",
  },
];

/** Env var names for the secret half, for the providers that have one. */
export const SECRET_ENV_NAMES: Record<string, string[]> = {
  higgsfield: ["HIGGSFIELD_SECRET", "HIGGSFIELD_API_SECRET"],
};

export interface LocalEndpoints {
  comfyui: boolean;
  ollama: boolean;
}

/**
 * Is the app usable at all?
 *
 * Only a key that can make something counts. With any other key, or with only
 * Ollama running, the app would look ready and then refuse every generation.
 */
export const isAppConfigured = (configured: string[]): boolean =>
  configured.some(canGenerate);

/** Human summary of local detection. */
export function localStatusLabel(local: LocalEndpoints | null): string {
  if (!local) return "Not checked yet";
  const up = [
    local.comfyui ? "ComfyUI" : null,
    local.ollama ? "Ollama" : null,
  ].filter(Boolean);
  if (up.length === 0) return "Nothing detected on this machine";
  return `${up.join(" and ")} detected`;
}

/**
 * What we are allowed to say about a stored credential.
 *
 * The bridge only ever returns booleans, so this is the complete vocabulary for
 * the "is it set" display. There is deliberately no branch that could render a
 * value, masked or otherwise.
 */
export function keyStatusLabel(state: {
  hasKey: boolean;
  hasSecret: boolean;
  needsKey: boolean;
  needsSecret: boolean;
}): string {
  if (!state.needsKey && !state.needsSecret) return "No key needed";
  if (state.needsSecret) {
    if (state.hasKey && state.hasSecret) return "Key and secret stored";
    if (state.hasKey) return "Secret missing";
    if (state.hasSecret) return "Key missing";
    return "Not set";
  }
  return state.hasKey ? "Key stored" : "Not set";
}

/** True when everything this provider needs is present. */
export function keyStateComplete(state: {
  hasKey: boolean;
  hasSecret: boolean;
  needsKey: boolean;
  needsSecret: boolean;
}): boolean {
  return (
    (!state.needsKey || state.hasKey) && (!state.needsSecret || state.hasSecret)
  );
}

// ── Validation ─────────────────────────────────────────────────────────────

export type ValidationState =
  | { kind: "idle" }
  | { kind: "testing" }
  | { kind: "ok"; detail: string }
  | { kind: "bad"; detail: string }
  /** Stored, but the test did not say that the key works. */
  | { kind: "saved"; detail: string }
  /** `validate_key` is not reachable — no Tauri shell, or an older Rust build. */
  | { kind: "unavailable" };

export type ValidationTone = "pending" | "ok" | "bad" | "neutral";

export interface ValidationView {
  label: string;
  tone: ValidationTone;
}

/**
 * Provider error bodies are occasionally a whole HTML page. Clamping here keeps
 * one bad response from pushing every other row off the screen.
 */
const MAX_DETAIL = 120;

function clamp(detail: string): string {
  const trimmed = detail.trim().replace(/\s+/g, " ");
  if (trimmed.length <= MAX_DETAIL) return trimmed;
  return `${trimmed.slice(0, MAX_DETAIL - 1)}…`;
}

/**
 * The one place validation turns into something on screen. Returning null for
 * idle means a row that has never been tested shows nothing at all, rather than
 * an "unknown" chip that reads like a problem.
 */
export function validationView(state: ValidationState): ValidationView | null {
  switch (state.kind) {
    case "idle":
      return null;
    case "testing":
      return { label: "Testing…", tone: "pending" };
    case "ok":
      return { label: clamp(state.detail) || "Key works", tone: "ok" };
    case "bad":
      return { label: clamp(state.detail) || "Key rejected", tone: "bad" };
    case "saved":
      return { label: clamp(`Saved. ${state.detail}`), tone: "neutral" };
    case "unavailable":
      return {
        label: "Testing needs the desktop app",
        tone: "neutral",
      };
  }
}

/** What a failed key test means for the person who pasted the key. */
export type KeyProblem = "rejected" | "no-credit" | "offline" | "busy" | "unknown";

/**
 * Sort the sentence from `validate_key` (src-tauri/src/validate.rs) by what the
 * person has to do next. A sentence this does not know is "unknown", never
 * "rejected": only a real refusal may say that the key is wrong.
 */
export function keyProblem(detail: string): KeyProblem {
  if (detail.includes("rejected this key")) return "rejected";
  if (detail.includes("no credit")) return "no-credit";
  if (detail.includes("could not reach")) return "offline";
  if (detail.includes("having problems") || detail.includes("did not respond"))
    return "busy";
  return "unknown";
}

/**
 * May a typed key be stored? Not one that the provider refused. And when nobody
 * could check it, a stored key stays: it may work, and fal shows a key only once.
 * The same rule is `may_replace` in src-tauri/src/validate.rs, for the .env import.
 */
export const mayStore = (problem: KeyProblem | null, replaces: boolean): boolean =>
  problem !== "rejected" &&
  !(replaces && (problem === "offline" || problem === "busy"));

/**
 * Was a generation refused because its key is missing? (The sentences are in
 * crates/hickeyfield-core/src/route.rs.) A key that is stored says nothing here:
 * a person with only an OpenAI key gets the same refusal as a person with none.
 */
export const isMissingKey = (refusal: string): boolean =>
  refusal.includes("no key is set for that provider") ||
  refusal.includes("add a key for one of");

/** fal refuses each request of an account with no money with these words (403, seen in public reports of other people). */
export const isNoMoney = (refusal: string): boolean =>
  /exhausted balance|top up your balance/i.test(refusal);

/**
 * A refusal in words for a person who never used a key before. Only the two
 * refusals that a new person meets: everything else stays as the provider
 * wrote it, because that is more specific than a paraphrase.
 */
export const plainRefusal = (refusal: string): string =>
  isMissingKey(refusal)
    ? "This model needs a key that is not in the app yet."
    : isNoMoney(refusal)
      ? "Your fal account has no money. Add some at fal, then press Generate again."
      : refusal;

/** Where a person adds credit at fal (fal.ai/docs, "What happens when my credits run out?"). */
export const FAL_BILLING_URL = "https://fal.ai/dashboard/billing";
