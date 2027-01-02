# Hickeyfield

A free, open-source desktop studio for AI video and image generation. Bring
your own API keys and pay providers directly at cost — there is no subscription,
no credits, no plan gating, and nothing to pay us.

A *hickey* is the speck of dirt that prints as a haloed blemish — the flaw that
proves a thing went through a real press rather than a renderer.

> Hickeyfield is an independent open-source project. It is not affiliated with,
> endorsed by, or sponsored by Higgsfield, Inc.

**Status: early, and honest about it.** Hickeyfield generates: you add a provider
key, pick a use case, attach media if the job needs it, and get real video and
images back, saved to a folder you choose. What is *verified end to end* is the
fal route on macOS — upload, submit, poll, download, play. Windows builds in CI
on every commit but has not been exercised by hand. The surfaces beyond the
generator (library, audio, studios) are not built yet.

## Install

On a Mac with Apple silicon and macOS 13 or later, install it from its page:

**[publikhq.com/hickeyfield](https://publikhq.com/hickeyfield)**

There is no Windows download. On Windows, build it yourself: see
[On Windows](#on-windows).

On the first start the app shows three steps: open [fal.ai](https://fal.ai) and
make an account, make a key there and copy it, paste it into the app. The app
tests the key and tells you if it works. You pay fal for what you make, and fal
may ask you to add money first. Most models run on this one key. A Higgsfield
key works for the models that show `higgsfield` in the model list. You can save
keys of the other providers (behind **I have keys from other providers**), but
the app cannot make anything with them today, and not with a local ComfyUI or
Ollama.

## Sign in with publik

Hickeyfield opens with **Sign in with publik**. The button opens the sign-in
page in your browser, and the app opens at once when you are signed in. There
is no pay screen. Your provider keys work exactly as before, and Settings has
**Use my own keys**.

The app counts usage: `app_opened` once per launch and `active_session` every
30 minutes, with your publik install key, so you count once across your
devices. No prompts, file names or keys are sent. To turn counting off, set
`DO_NOT_TRACK=1` in the environment, or put `{"usage": false}` in
`~/Library/Application Support/publik/consent.json`. Details:
https://publikhq.com/skills/telemetry.md

A release build needs the publik app token for this listing: `PUBLIK_APP_TOKEN`
at build time, or `src-tauri/publik-app-token.txt` (public by design). A build
with neither says "This build has no publik app token."

## Updates

Hickeyfield updates itself. It checks at start and once a day, downloads and
verifies a signed update, and asks before it restarts. The app menu has
**Check for Updates…**. Set `PUBLIK_NO_AUTO_UPDATE=1` to turn off the
automatic checks. Releases, the key and roll back: [docs/updates.md](docs/updates.md).

## Why

The best AI media tools are harnesses: they wrap third-party models in presets
and a good interface. The interface is the product, and the interface is
reproducible. What isn't reproducible is subsidised bulk model pricing — which
is exactly what a subscription buys you, and exactly what you don't need if you
already hold your own API keys.

So: same features, same workflow, your keys, at cost.

### What that costs

On flagship video you may pay slightly more per generation than a bulk
subscriber, because large platforms buy in volume and subsidise. On Veo
Fast/Lite, Grok direct, Gemini Omni, Seedream, Recraft, upscaling and every
self-hosted path, you pay considerably less. And you never pay for a month you
didn't use.

Hickeyfield always shows the real USD cost before you submit, computed from live
provider price feeds rather than an opaque credit integer.

## What it does today

The generator is organised by **use case** rather than by model, and each one
offers only the models that can actually do that job — so a model that cannot
take a video never appears under *Edit Video*, instead of failing after you have
attached one and pressed Generate.

- **New Video** · text to video
- **Animate Image** · a still becomes a shot
- **Edit Video** · change something in footage you already have
- **New Image** · text to image

Everything a request depends on is checked against the provider's own published
schema before anything is sent: which inputs the endpoint accepts, which values
it enumerates, and what shape the result will be. A setting the endpoint does
not have is reported rather than silently dropped, and a value it will not
accept is refused before you are charged rather than after.

Prompts can be expanded through a filmmaking corpus — camera, lens, light,
motion — either deterministically from a preset, or through a local model via
Ollama. Nothing is sent anywhere for this unless you ask for it.

## Architecture

Tauri v2 — a Rust core with a React UI in the system webview.

```
crates/hickeyfield-core/   provider adapters, routing, job engine, presets, costs
                        (no Tauri dependency, so tests run in seconds)
src-tauri/              the desktop shell: commands, events, window lifecycle
ui/                     React + Vite frontend
scripts/                signing, verification and provenance tooling
provenance/             one-way hashes used by the copy-provenance lint
```

Being native rather than a web app is load-bearing, not incidental:

- **No CORS**, so every provider is reachable directly, including the several
  that refuse browser requests outright.
- **No proxy**, and therefore no server that could hold or leak a key.
- **Keys live in the OS keychain** — macOS Keychain, Windows Credential Manager
  — and never cross into the webview. The UI can ask *whether* a key is set; it
  can never read one.
- **Jobs run in the Rust core**, so they survive the window closing and reattach
  on relaunch.
- **Export uses native FFmpeg** with hardware encoding, so there is no length or
  resolution ceiling.

## Development

Requires Rust (1.85+), Node 24, and pnpm 11.

```sh
cd ui && pnpm install
cd .. && ui/node_modules/.bin/tauri dev
```

Run the gates the way CI does:

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo deny check
./scripts/lint-provenance.py
```

**Always build through `tauri build`** (or `scripts/build-macos.sh`), never a
bare `cargo build`. A plain cargo build does not bundle the frontend, and the
resulting app opens to a blank white window.

### On Windows

It also needs the Microsoft C++ Build Tools. Run this in Git Bash:

```sh
./scripts/fetch-ffmpeg.sh --target x86_64-pc-windows-msvc
cd ui && pnpm install && cd ..
ui/node_modules/.bin/tauri build --bundles nsis --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

The installer is in `target/release/bundle/nsis`. These are the steps of our CI,
which builds it on each pull request. Nobody has tried the app on Windows by
hand, and a build without a publik app token stops at the sign-in (see
[Sign in with publik](#sign-in-with-publik)).

### Releasing on macOS

```sh
scripts/build-macos.sh          # signs, notarizes, staples both app and dmg
scripts/verify-macos.sh         # proves it is actually installable
```

The build script refuses to proceed with anything other than a Developer ID
Application identity, because a development certificate signs cleanly and is
still rejected by Gatekeeper on someone else's machine. The verify script
quarantines a copy the way a browser download would and asks Gatekeeper the same
question it asks at double-click time — a bundle can pass `codesign --verify`
and still be refused.

## Provenance

Two CI lints protect the line between reimplementing a workflow and copying
someone's work:

- **No third-party media hosts** may appear anywhere in the repo. Every preview
  and sample is generated by us.
- **No verbatim third-party product copy** in strings we ship. Short functional
  labels are unavoidable; anything longer is written by us. This is checked
  against one-way hashes, so no third-party text is ever stored here.

The model catalogue is seeded from `higgsfield-ai/cli`'s `MODELS.md`, which is
MIT licensed and published by its authors as a machine-readable specification.
See `NOTICE`.

## License

AGPL-3.0-or-later. See `LICENSE`, and `NOTICE` for bundled third-party
components.
