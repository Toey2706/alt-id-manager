# Player press-and-hold helper (experimental)

Build this checkout using the existing Alt ID Manager build procedure. This
change does not update an already installed copy or publish a GitHub release.

In **Settings → Accounts → Player security prompt**, enable **Automatically
hold the security button**. The hold time defaults to 8 seconds (1–15 seconds).
Disabling the option cancels an active hold. Switching windows or moving the
mouse away from the button also cancels it.

The helper checks Roblox Player windows tracked by this manager every two
seconds. A matching English instruction AND button label are required. It
temporarily brings a matching window forward, captures it again, then holds
the mouse at the detected button. It shares the AFK input lock. Captures stay
in memory; no CAPTCHA service or API key is used.

The reference in `src-tauri/src/security_prompt.rgb` is a 310×84 RGB crop of the
user-supplied prompt, starting at (144, 68). It includes the instruction and
button only, with no reference ID or account information. Recognition is
limited to this English layout and color scheme. Unknown/black/minimized
captures are skipped. DPI scaling and other Roblox prompt versions still
need live testing.

There is one hold attempt until the prompt disappears; a failed hold is left
for manual completion. To retry, disable the option, wait at least two seconds,
then enable it again. Holding the button does not prove Roblox accepted the
verification. See the Session console for detection/hold messages.

## Verification

- Compile/run the detector without Tauri: `rustc --edition=2021 --test src-tauri/src/security_prompt.rs -o security-tests.exe`, then run the executable.
- UI: `bun run test src/components/settings/settingsHelp.test.tsx`.
- `bun run typecheck` and the standard Rust checks/build from the repository.
- Live acceptance: launch a Roblox account from this build, enable the helper,
  and wait for a real prompt. Confirm detection, release when the prompt
  disappears, and continued play. Also check cancellation by switching
  windows, moving the mouse, disabling the option, and closing the client.
  Confirm that a failed attempt does not loop and that unrelated blue game
  buttons do not trigger it. Live acceptance has not yet been performed.
