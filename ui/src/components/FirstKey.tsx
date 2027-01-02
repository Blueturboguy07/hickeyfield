import { useCallback, useEffect, useId, useRef, useState } from "react";
import { openExternal, setKey, validateKey } from "../api";
import {
  FAL_BILLING_URL,
  keyProblem,
  mayStore,
  type KeyProblem,
  type ProviderInfo,
} from "../lib/providers";
import { CheckIcon, ExternalIcon } from "./Icons";
import { SecretInput } from "./ProviderRow";

type Status =
  | { kind: "idle" }
  | { kind: "testing" }
  | { kind: "ok" }
  /** The keychain refused the write. */
  | { kind: "not-saved"; detail: string }
  /** `kept`: the key from before is still the stored one. */
  | { kind: "bad"; problem: KeyProblem; kept?: boolean };

/** What is wrong and what to do, for a person who never used a key before. */
const PROBLEM_TEXT: Record<KeyProblem, string> = {
  rejected:
    "fal does not accept this key. Copy the whole key again, or make a new one in step 2.",
  "no-credit":
    "The key is right, but your fal account has no money. Add some at fal, then try again.",
  offline:
    "Hickeyfield cannot reach fal. Check your internet connection, then try again.",
  busy: "fal does not answer right now. Try again in a minute.",
  unknown:
    "Hickeyfield could not check the key. It is saved, so you can try again or go on.",
};

/**
 * The first screen: one key, three steps.
 *
 * For a person who never heard of fal or of an API key. Everything for people
 * who already have keys stays behind the one link in the footer.
 */
export function FirstKey({
  info,
  hasKey,
  onChanged,
  onFirstPicture,
  onOtherProviders,
  onSkip,
  onClose,
}: {
  info: ProviderInfo;
  /** A key for this provider is stored already. */
  hasKey: boolean;
  onChanged: () => void;
  onFirstPicture: () => void;
  onOtherProviders: () => void;
  onSkip: () => void;
  onClose: () => void;
}) {
  const fieldId = useId();
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const nextButton = useRef<HTMLButtonElement>(null);

  const testing = status.kind === "testing";
  const typed = draft.trim() !== "";

  const connect = useCallback(async () => {
    const key = draft.trim();
    if (!key || testing) return;
    setStatus({ kind: "testing" });
    // Tested before it is stored. A wrong key must not replace one that works
    // (fal shows a key only once), and with a wrong key stored the app looks
    // ready: Generate would fail instead of leading back here.
    const res = await validateKey(info.slug, key);
    const problem = res?.ok ? null : keyProblem(res?.detail ?? "");
    if (!mayStore(problem, hasKey)) {
      setStatus({ kind: "bad", problem: problem!, kept: hasKey });
      return;
    }
    try {
      await setKey(info.slug, key, false);
    } catch (e) {
      const detail = typeof e === "string" ? e : e instanceof Error ? e.message : "";
      setStatus({ kind: "not-saved", detail });
      return;
    }
    if (problem) {
      setStatus({ kind: "bad", problem });
    } else {
      // The key is in the keychain now, so it does not stay in the page.
      setDraft("");
      setStatus({ kind: "ok" });
    }
    onChanged();
  }, [draft, testing, hasKey, info.slug, onChanged]);

  // Enter in the field connects; the next Enter must go on, not do nothing.
  useEffect(() => {
    if (status.kind === "ok") nextButton.current?.focus();
  }, [status.kind]);

  return (
    <div className="start">
      <div className="start-head">
        <h3 className="start-title">Three steps to your first picture</h3>
        <p className="start-lead">
          Hickeyfield is free. You pay a company called fal for each picture or
          video it makes.
        </p>
      </div>

      <ol className="start-steps">
        <li className="start-step">
          <div className="start-step-text">
            <h4 className="start-step-title">Open fal.ai and make an account</h4>
            <p className="start-step-note">
              You may have to add money there before your first picture.
            </p>
          </div>
          <button
            type="button"
            className={`btn ${typed || hasKey ? "btn-outline" : "btn-primary"}`}
            onClick={() => void openExternal(info.keyUrl)}
          >
            Open fal.ai
            <ExternalIcon size={14} />
          </button>
        </li>

        <li className="start-step">
          <div className="start-step-text">
            <h4 className="start-step-title">Make a key and copy it</h4>
            <p className="start-step-note">
              On the fal page, press <strong>Create Key</strong>, type any name
              and choose <strong>API</strong>. Copy the key right away: fal shows
              it only once.
            </p>
          </div>
        </li>

        <li className="start-step">
          <div className="start-step-text">
            <h4 className="start-step-title">
              {status.kind === "ok" ? "You are ready" : "Paste it here"}
            </h4>
            {status.kind === "ok" ? (
              <div className="start-done">
                <p className="start-status" data-tone="ok" role="status">
                  <CheckIcon size={16} />
                  It works. Hickeyfield is connected to fal.
                </p>
                <button
                  ref={nextButton}
                  type="button"
                  className="btn btn-primary"
                  onClick={onFirstPicture}
                >
                  Make my first picture
                </button>
              </div>
            ) : (
              <div className="start-field">
                <SecretInput
                  id={fieldId}
                  label="fal key"
                  placeholder={
                    hasKey && !typed
                      ? "A key is saved. Paste a new one to replace it"
                      : "Paste your fal key"
                  }
                  value={draft}
                  onChange={(next) => {
                    if (testing) return;
                    setDraft(next);
                    setStatus({ kind: "idle" });
                  }}
                  onCommit={() => void connect()}
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!typed || testing}
                  onClick={() => void connect()}
                >
                  {testing ? "Checking…" : "Connect"}
                </button>
              </div>
            )}

            {status.kind === "ok" ? (
              <p className="start-step-note">
                A new fal account can be empty.{" "}
                <BillingLink />
              </p>
            ) : status.kind === "bad" ? (
              <p className="start-status" data-tone="bad" role="alert">
                {PROBLEM_TEXT[status.problem]}{" "}
                {status.kept
                  ? "The key from before stays saved."
                  : status.problem === "busy"
                    ? "Your key is saved."
                    : null}{" "}
                {status.problem === "no-credit" ? <BillingLink /> : null}
              </p>
            ) : status.kind === "not-saved" ? (
              <p className="start-status" data-tone="bad" role="alert">
                This computer did not let Hickeyfield save the key. Try again.
                {status.detail ? ` (${status.detail})` : ""}
              </p>
            ) : (
              <p className="start-step-note" role="status">
                {testing
                  ? "Asking fal if the key works…"
                  : "The key is like a password for your fal account. It is saved only on this computer."}
              </p>
            )}
          </div>
        </li>
      </ol>

      <div className="start-footer">
        <button type="button" className="link-button" onClick={onOtherProviders}>
          I have keys from other providers
        </button>
        {hasKey ? (
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Done
          </button>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={onSkip}>
            Skip for now
          </button>
        )}
      </div>
    </div>
  );
}

function BillingLink() {
  return (
    <button
      type="button"
      className="link-button"
      onClick={() => void openExternal(FAL_BILLING_URL)}
    >
      Add money at fal
      <ExternalIcon size={13} />
    </button>
  );
}
