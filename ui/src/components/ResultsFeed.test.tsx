// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const openExternal = vi.fn(async (_url: string) => undefined);
vi.mock("../api", () => ({ openExternal: (url: string) => openExternal(url) }));

import { FAL_BILLING_URL } from "../lib/providers";
import { ResultsFeed } from "./ResultsFeed";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const show = (error: string, onSetup?: () => void) =>
  act(() =>
    root.render(
      <ResultsFeed
        jobs={[]}
        error={error}
        onSetup={onSetup}
        selectedId={null}
        onSelect={() => undefined}
        onCancel={() => undefined}
        onFocusPrompt={() => undefined}
      />,
    ),
  );
const button = (name: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent === name);

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  openExternal.mockClear();
});

describe("a refused generation", () => {
  it("says in plain words that the fal account has no money", () => {
    show(
      'HTTP 403: {"detail": "User is locked. Reason: Exhausted balance. Top up your balance at fal.ai/dashboard/billing."}',
    );
    const text = host.querySelector(".feed-error-text")?.textContent;
    expect(text).toBe(
      "Your fal account has no money. Add some at fal, then press Generate again.",
    );
    act(() => button("Add money at fal")?.click());
    expect(openExternal).toHaveBeenCalledWith(FAL_BILLING_URL);
  });

  it("says in plain words that a key is missing", () => {
    show(
      "the pinned route fal:fal-ai/flux/schnell cannot be used: no key is set for that provider",
      () => undefined,
    );
    expect(host.querySelector(".feed-error-text")?.textContent).toBe(
      "This model needs a key that is not in the app yet.",
    );
    expect(button("Add a key")).toBeTruthy();
    expect(button("Add money at fal")).toBeUndefined();
  });

  it("keeps every other text of the provider", () => {
    show("HTTP 422: image_url is too small");
    expect(host.querySelector(".feed-error-text")?.textContent).toBe(
      "HTTP 422: image_url is too small",
    );
  });
});
