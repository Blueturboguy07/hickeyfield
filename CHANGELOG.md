# Changelog

Each release has a `## <version>` section. `scripts/publik-release.sh` puts the section in the
release notes and in the update feed (`latest.json`), so the app shows it with the update.
Older releases: https://github.com/Blueturboguy07/hickeyfield/releases

## 0.1.9

**Repaired** - Generate uses your fal key at the first press. Before, the app refused it for many models until you chose another route.

- A new key never replaces a good one without a test. This is true for Save in Settings and for the import of a `.env` file.
- Each key says what it can do today. Pictures and videos need a fal key. A Higgsfield key works for some models.
- "Keep it" in the delete question no longer opens Settings.
- The Tab key stays in the open window.

## 0.1.8

**New** - A simple first screen: three steps to your first picture. Open fal.ai, make a key, paste it.

- The app tests the key at once. If it does not work, the app says why and what to do.
- All other providers and the import of a `.env` file are behind "I have keys from other providers".
- The test of a fal key in Settings is repaired too.
- If you press Generate without a key, or with an empty fal account, the app says so in plain words. A button takes you to the right place.

## 0.1.7

No new function. This version has newer libraries with security repairs, and its own build of FFmpeg from the official sources.

## 0.1.6

A short step shows the button for bug reports and ideas. You see it one time.

- "Report a Bug" now asks for ideas too. If you leave your email, we respond within 24 hours.

## 0.1.5

**New** - Report a Bug: the button at the top right and on the app's icon opens a page that goes to the people who build the app.

- The button is left of Settings. Also in the Help menu and in the menu of the Dock icon.
- The sign-in dialog has a "Report a Bug" button too.

## 0.1.4

After you sign in with publik, the app opens at once. The "Choose how to pay for AI" screen is gone.

- Your provider keys work as before. Hickeyfield makes images and videos with them.
- Settings still has "Use my own keys".

## 0.1.3

No change in the app. Hickeyfield 0.1.3 is the same app as 0.1.2.

- This is the first version that reaches you through the self-updater: Hickeyfield 0.1.2 finds it, checks its signature, installs it, and asks "Restart" or "Later".
- It is the first release made with one command (`scripts/publik-release.sh`).

## 0.1.2

Hickeyfield now updates itself.

- The app checks for a new version 10 seconds after it opens, and then once a day.
- "Check for Updates…" in the app menu checks at once.
- The app installs only an update that is signed with the Hickeyfield update key. It never installs an older version.
- When an update is ready, the app asks "Restart" or "Later".
- Tauri 2.11 → 2.12.
