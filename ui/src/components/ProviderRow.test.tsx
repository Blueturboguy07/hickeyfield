import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setKey, validateKey } from "../api";
import { PROVIDER_CATALOG } from "../lib/providers";
import { ProviderRow } from "./ProviderRow";

vi.mock("../api", () => ({
  openExternal: vi.fn(),
  setKey: vi.fn(async () => undefined),
  validateKey: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
const text = () => host.textContent ?? "";
const show = (slug: string, hasKey: boolean) => {
  const info = PROVIDER_CATALOG.find((p) => p.slug === slug)!;
  return act(async () =>
    root.render(
      <ProviderRow
        info={info}
        state={{ provider: slug, hasKey, hasSecret: hasKey && info.needsSecret, needsKey: true, needsSecret: info.needsSecret }}
        manage
        onChanged={vi.fn()}
      />,
    ),
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("what a stored key does today", () => {
  it("says that a key of a provider with no client makes nothing", async () => {
    await show("openai", true);
    expect(text()).toContain("Key stored, not used today");
    expect(text()).toContain("Hickeyfield cannot make anything with this key today");
    expect(text()).not.toContain("GPT image generation");
    expect(host.querySelector(".provider-row-status")?.hasAttribute("data-complete")).toBe(false);
  });

  it("says where a Higgsfield key works, and nothing extra about fal", async () => {
    await show("higgsfield", true);
    expect(text()).toContain("Works only for models that show higgsfield");
    expect(host.querySelector(".provider-row-status")?.hasAttribute("data-complete")).toBe(true);
    await show("fal", true);
    expect(text()).toContain("Key stored");
    expect(text()).not.toContain("today");
  });
});

describe("Save", () => {
  const WRONG = "rejected this key — check it was copied whole, and that it has not been revoked";
  const type = (label: string, value: string) =>
    act(async () => {
      const { htmlFor } = [...host.querySelectorAll("label")].find((l) => l.textContent === label)!;
      const field = document.getElementById(htmlFor) as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const save = () =>
    act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Save")!.click());
  const answers = (ok: boolean, detail: string) =>
    vi.mocked(validateKey).mockResolvedValue({ ok, detail });

  it.each([
    ["refused", `fal.ai ${WRONG}`],
    ["not checked, no internet", "could not reach fal.ai — check your connection"],
    ["not checked, fal is down", "fal.ai is having problems — try again shortly"],
  ])("keeps a stored key when the new one is %s", async (_why, detail) => {
    answers(false, detail);
    await show("fal", true);
    await type("fal.ai API key", "typed:key");
    await save();
    expect(vi.mocked(validateKey).mock.calls).toEqual([["fal", "typed:key", undefined]]);
    expect(setKey).not.toHaveBeenCalled();
    expect(text()).toContain(`The old key stays. ${detail}`);
    expect(host.querySelector("input")!.value).toBe("typed:key");
  });

  it("stores a good key, and a first key that nobody could check", async () => {
    answers(true, "key works");
    await show("fal", true);
    await type("fal.ai API key", "good:key");
    await save();
    expect(text()).toContain("key works");
    expect(host.querySelector("input")!.value).toBe("");
    answers(false, "could not reach OpenAI — check your connection");
    await show("openai", false);
    await type("OpenAI API key", "sk-x");
    await save();
    expect(text()).toContain("Saved. could not reach OpenAI");
    expect(vi.mocked(setKey).mock.calls).toEqual([
      ["fal", "good:key", false],
      ["openai", "sk-x", false],
    ]);
  });

  it("tests both halves of a Higgsfield pair together", async () => {
    answers(false, `Higgsfield ${WRONG}`);
    await show("higgsfield", true);
    await type("Higgsfield API key", "k2");
    await save();
    expect(text()).toContain("The old key stays. Enter the key and its secret together.");
    answers(false, "could not verify against Higgsfield (HTTP 404) — the key may still be fine");
    await type("Higgsfield API secret", "s2");
    await save();
    expect(vi.mocked(validateKey).mock.lastCall).toEqual(["higgsfield", "k2", "s2"]);
    expect(vi.mocked(setKey).mock.calls).toEqual([
      ["higgsfield", "k2", false],
      ["higgsfield", "s2", true],
    ]);
  });
});
