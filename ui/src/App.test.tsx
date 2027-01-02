import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";

vi.mock("./report", () => ({ visit: vi.fn() }));

const g = globalThis as Record<string, unknown>;
g.IS_REACT_ACT_ENVIRONMENT = true;
g.PublikReport = { mount: () => () => undefined, step: vi.fn(), note: vi.fn() };
Element.prototype.scrollIntoView = vi.fn();

/** The routes of the first model of New Video and of New Image, as the registry has them. */
const ROUTES = {
  gemini_omni: ["google", "fal"],
  veo3_1: ["google", "fal", "vaig", "higgsfield"],
};
const CLIENTS = ["fal", "higgsfield"];

/** A stand-in for the shell. It refuses what crates/hickeyfield-core/src/route.rs refuses. */
function shell(keys: string[], local = false) {
  const submitted: string[] = [];
  const models = () =>
    Object.entries(ROUTES).map(([id, providers]) => ({
      id,
      display_name: id,
      modality: "video",
      is_launch: true,
      routes: providers.map((provider) => ({
        id: `${provider}:${id}`,
        provider,
        slug: id,
        available: CLIENTS.includes(provider) && keys.includes(provider),
        unavailable_reason: CLIENTS.includes(provider)
          ? `Needs a ${provider} key`
          : `Hickeyfield has no client for ${provider} yet`,
      })),
    }));
  const answers: Record<string, (a: Record<string, any>) => unknown> = {
    key_states: () => [],
    configured_providers: () => [...keys, "local"],
    local_endpoints: () => ({ comfyui: false, ollama: local }),
    list_use_cases: () => [{ slug: "text-to-video", label: "New Video", blurb: "", slots: [] }],
    list_models: models,
    models_for_use_case: models,
    list_presets: () => [],
    list_jobs: () => [
      { id: "job-1", model_id: "gemini_omni", status: "completed", prompt: "a red boat", results: [] },
    ],
    submit_job: (a) => void submitted.push(JSON.stringify(a)),
  };
  (window as any).__TAURI_INTERNALS__ = {
    transformCallback: () => 0,
    convertFileSrc: (x: string) => x,
    invoke: async (cmd: string, a: Record<string, any>) => {
      if (!answers[cmd]) throw `no command ${cmd}`;
      return answers[cmd](a);
    },
  };
  return { keys, submitted };
}

let root: Root;
let host: HTMLElement;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
const start = async () => {
  await act(async () => root.render(<App />));
  await settle();
};
const byName = (name: string | RegExp) =>
  [...host.querySelectorAll("button")].find((b) => {
    const said = b.getAttribute("aria-label") ?? b.textContent ?? "";
    return typeof name === "string" ? said === name : name.test(said);
  })!;
const press = async (name: string | RegExp) => {
  await act(async () => byName(name).click());
  await settle();
};
const dialogs = () =>
  [...host.querySelectorAll('[role="dialog"]')].map((d) => d.getAttribute("aria-label"));
const generate = () => host.querySelector<HTMLButtonElement>(".generate-button")!;
const note = () => host.querySelector("#generate-note")!.textContent ?? "";

beforeEach(() => {
  window.localStorage.setItem("hickeyfield.onboarding.skipped", "1");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  window.localStorage.clear();
  delete (window as any).__TAURI_INTERNALS__;
});

describe("the question before a generation is deleted", () => {
  it.each(["Keep it", "Close Delete generation"])("goes away with %s, and opens nothing", async (way) => {
    shell(["fal"]);
    await start();
    await press(/^Delete/);
    expect(dialogs()).toEqual(["Delete generation"]);
    await press(way);
    expect(dialogs()).toEqual([]);
  });
});

describe("the app behind an open window", () => {
  it("cannot be reached with the Tab key", async () => {
    shell(["fal"]);
    await start();
    const behind = [".titlebar", ".workspace"].map((s) => host.querySelector(s)!);
    expect(behind.map((e) => e.hasAttribute("inert"))).toEqual([false, false]);
    for (const [open, close] of [
      ["Settings", "Done"],
      [/^Delete/, "Keep it"],
    ] as const) {
      await press(open);
      expect(behind.map((e) => e.hasAttribute("inert"))).toEqual([true, true]);
      expect(host.querySelector<HTMLElement>(".overlay-backdrop")!.tabIndex).toBe(-1);
      await press(close);
      expect(behind.map((e) => e.hasAttribute("inert"))).toEqual([false, false]);
    }
  });
});

describe("Generate", () => {
  const firstPress = async () => {
    const field = host.querySelector<HTMLTextAreaElement>("#prompt-input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "a red boat");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => generate().click());
    await settle();
  };

  it("uses the way that the stored key opens, not the first one in the list", async () => {
    const { submitted } = shell(["fal"]);
    await start();
    await firstPress();
    expect(submitted).toHaveLength(1);
    expect(submitted[0]).toContain("fal:gemini_omni");
  });

  it("starts with a model that the only key can run", async () => {
    const { submitted } = shell(["higgsfield"]);
    await start();
    await firstPress();
    expect(submitted[0]).toContain("higgsfield:veo3_1");
  });

  it("names the missing key when an old job comes back with Rerun", async () => {
    shell(["higgsfield"]);
    await start();
    await press("Rerun");
    await firstPress();
    expect(note()).toBe("Needs a fal key. Or pick another model.");
  });

  it("follows a key that comes in later", async () => {
    const s = shell([]);
    await start();
    expect(generate().textContent).toBe("Add a fal key");
    await press("Add a fal key");
    s.keys.push("fal");
    (window as any).__TAURI_INTERNALS__.invoke = ((old) => async (cmd: string, a: any) =>
      cmd === "validate_key" ? { ok: true, detail: "key works" } : cmd === "set_key" ? null : old(cmd, a))(
      (window as any).__TAURI_INTERNALS__.invoke,
    );
    const field = host.querySelector<HTMLInputElement>(".start input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "good:key");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press("Connect");
    await press("Make my first picture");
    await firstPress();
    expect(s.submitted[0]).toContain("fal:gemini_omni");
  });

  it.each([
    ["only an OpenAI key", ["openai"], false],
    ["only Ollama", [], true],
  ])("says what works today with %s", async (_who, keys, ollama) => {
    shell(keys as string[], ollama as boolean);
    await start();
    expect(generate().textContent).toBe("Add a fal key");
    expect(note()).toContain("fal key");
  });
});
