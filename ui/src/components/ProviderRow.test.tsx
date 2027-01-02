import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
