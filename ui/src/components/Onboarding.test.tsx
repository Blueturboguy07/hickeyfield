import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openExternal, setKey, validateKey } from "../api";
import { PROVIDER_CATALOG, isMissingKey, keyProblem } from "../lib/providers";
import { Onboarding } from "./Onboarding";
import { ResultsFeed } from "./ResultsFeed";

vi.mock("../api", () => ({
  importEnv: vi.fn(),
  openExternal: vi.fn(async () => undefined),
  setKey: vi.fn(async () => undefined),
  validateKey: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEY = "not-a-real-key:0000";
const REJECTED =
  "fal.ai rejected this key — check it was copied whole, and that it has not been revoked";

let root: Root;
let host: HTMLElement;
const on = {
  onClose: vi.fn(),
  onSkip: vi.fn(),
  onFirstPicture: vi.fn(),
  onChanged: vi.fn(),
};

const render = (open = true, hasKey = false) =>
  act(async () =>
    root.render(
      // A new onClose on each render, as the app does it.
      <Onboarding open={open} {...on} onClose={() => on.onClose()} catalog={PROVIDER_CATALOG} states={hasKey ? [{ provider: "fal", hasKey, hasSecret: false, needsKey: true, needsSecret: false }] : []} local={null} />,
    ),
  );
const text = () => host.textContent ?? "";
const button = (label: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent === label)!;
const press = (label: string) => act(async () => button(label).click());
const field = () => host.querySelector<HTMLInputElement>(".start input")!;
const type = (value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), value);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
const enter = () =>
  act(async () => {
    field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
const answers = (ok: boolean, detail: string) =>
  vi.mocked(validateKey).mockResolvedValue({ ok, detail });

beforeEach(async () => {
  vi.clearAllMocks();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await render();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("the first screen", () => {
  it("asks for one key and shows nothing for experts", async () => {
    expect(host.querySelectorAll(".start-step")).toHaveLength(3);
    expect(host.querySelectorAll("input")).toHaveLength(1);
    expect(host.querySelector("textarea")).toBeNull();
    await press("Open fal.ai");
    expect(openExternal).toHaveBeenCalledWith("https://fal.ai/dashboard/keys");
  });

  it("stores and tests a good key with Enter, then goes to the first picture", async () => {
    answers(true, "key works");
    await type(KEY);
    await enter();
    expect(vi.mocked(setKey).mock.calls).toEqual([["fal", KEY, false]]);
    expect(vi.mocked(validateKey).mock.calls).toEqual([["fal", KEY]]);
    expect(text()).toContain("It works");
    expect(host.innerHTML).not.toContain(KEY);
    expect(document.activeElement).toBe(button("Make my first picture"));
    await press("Make my first picture");
    expect(on.onFirstPicture).toHaveBeenCalledOnce();
  });

  it("keeps a wrong key in the field, and does not touch the keychain", async () => {
    answers(false, REJECTED);
    await type(KEY);
    await press("Connect");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "fal does not accept this key",
    );
    expect(field().value).toBe(KEY);
    // A key that works may be in there already. fal shows a key only once, so
    // overwriting it or taking it out would lose it for good.
    expect(setKey).not.toHaveBeenCalled();
  });

  it.each([
    ["could not reach fal.ai — check your connection", "Check your internet connection"],
    ["fal.ai accepted the key but the account has no credit", "your fal account has no money"],
  ])("does not blame the key for: %s", async (detail, shown) => {
    answers(false, detail);
    await type(KEY);
    await press("Connect");
    expect(text()).toContain(shown);
    expect(field().value).toBe(KEY);
    expect(setKey).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["could not reach fal.ai — check your connection", "Check your internet connection"],
    ["fal.ai is having problems — try again shortly", "fal does not answer right now"],
  ])("keeps a stored key when nobody could check the new one: %s", async (detail, shown) => {
    await render(true, true);
    answers(false, detail);
    await type(KEY);
    await press("Connect");
    expect(text()).toContain(shown);
    expect(text()).toContain("The key from before stays saved.");
    expect(setKey).not.toHaveBeenCalled();
  });

  it("does not let a late refusal touch a newer key", async () => {
    let refuse!: (v: { ok: boolean; detail: string }) => void;
    vi.mocked(validateKey).mockReturnValueOnce(new Promise((r) => (refuse = r)));
    await type("wrong:key");
    await press("Connect");
    // Closed while fal is slow, opened again, and now the right key.
    await render(false);
    await render(true);
    answers(true, "key works");
    await type(KEY);
    await press("Connect");
    await act(async () => refuse({ ok: false, detail: REJECTED }));
    expect(vi.mocked(setKey).mock.calls).toEqual([["fal", KEY, false]]);
    expect(text()).toContain("It works");
  });

  it("says so when the keychain refuses", async () => {
    answers(true, "key works");
    vi.mocked(setKey).mockRejectedValueOnce("User interaction is not allowed.");
    await type(KEY);
    await press("Connect");
    expect(text()).toContain("did not let Hickeyfield save the key");
    expect(text()).not.toContain("It works");
    expect(field().value).toBe(KEY);
  });

  it("opens everything from before behind the one link, and starts simple again", async () => {
    await press("I have keys from other providers");
    expect(host.querySelector("textarea")).not.toBeNull();
    expect(host.querySelectorAll(".provider-row")).toHaveLength(8);
    expect(text()).toContain("cannot make pictures or videos with them today");
    await render(false);
    await render(true);
    expect(host.querySelectorAll(".start-step")).toHaveLength(3);
  });

  it("can be skipped", async () => {
    await press("Skip for now");
    expect(on.onSkip).toHaveBeenCalledOnce();
  });

  it("leaves the focus in the field when the app renders again", async () => {
    field().focus();
    await render();
    expect(document.activeElement).toBe(field());
  });
});

it("knows every sentence the core says about a failed key test", () => {
  // Read from the Rust file, so a new wording there fails here.
  const rust = readFileSync("../src-tauri/src/validate.rs", "utf8").split("#[cfg(test)]")[0];
  for (const [said, problem] of [
    ["rejected this key", "rejected"],
    ["the account has no credit", "no-credit"],
    ["could not reach {name}", "offline"],
    ["is having problems", "busy"],
    ["did not respond in time", "busy"],
  ] as const) {
    expect(rust).toContain(said);
    expect(keyProblem(`fal.ai: ${said}`)).toBe(problem);
  }
  expect(keyProblem("could not verify against fal.ai (HTTP 404)")).toBe("unknown");
});

it("knows a refusal for a missing key, whatever other keys are stored", () => {
  const rust = readFileSync("../crates/hickeyfield-core/src/route.rs", "utf8").split("#[cfg(test)]")[0];
  for (const said of ["no key is set for that provider", "add a key for one of"]) {
    expect(rust).toContain(said);
    expect(isMissingKey(`the pinned route fal:x cannot be used: ${said}`)).toBe(true);
  }
  expect(isMissingKey("Hickeyfield has no client for that provider yet")).toBe(false);
});

it("leads from a refused generation back to the first screen when a key is missing", async () => {
  const onSetup = vi.fn();
  const feed = (setup?: () => void) =>
    act(async () =>
      root.render(
        <ResultsFeed jobs={[]} error="add a key for one of: fal.ai" onSetup={setup} selectedId={null} onSelect={vi.fn()} onCancel={vi.fn()} onFocusPrompt={vi.fn()} />,
      ),
    );
  await feed(onSetup);
  await press("Add a key");
  expect(onSetup).toHaveBeenCalledOnce();
  await feed();
  expect(button("Add a key")).toBeUndefined();
});
