import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTr } from "../i18n/text";
import { useSettings } from "../hooks/useSettings";
import { PageShell } from "../components/pages/PageShell";
import { SettingsPane } from "../components/settings/settingsLayout";
import { SectionLabel } from "../components/ui/SectionLabel";
import { Toggle } from "../components/ui/Toggle";
import { TextField } from "../components/ui/TextField";
import { Divider } from "../components/ui/Divider";
import { Button } from "../components/ui/Button";

/** Same check as the backend (`fork_valid_webhook_url`): Discord webhooks only. */
export function isDiscordWebhookUrl(url: string): boolean {
  const value = url.trim();
  return (
    !/\s/.test(value) &&
    ["https://discord.com/api/webhooks/", "https://discordapp.com/api/webhooks/", "https://canary.discord.com/api/webhooks/", "https://ptb.discord.com/api/webhooks/"].some(
      (prefix) => value.startsWith(prefix) && value.length > prefix.length + 10
    )
  );
}

/** The events the backend sends (commands/fork_extras.rs), with their option key. */
const EVENTS: { key: string; label: string }[] = [
  { key: "NotifyDropped", label: "An account dropped or its client closed unexpectedly" },
  { key: "NotifyReconnected", label: "An account reconnected" },
  { key: "NotifyReconnectFailed", label: "Auto-reconnect gave up" },
  { key: "NotifyNotResponding", label: "A client stopped responding" },
  { key: "NotifyWrongAccount", label: "An account opened as a different Roblox account" },
  { key: "NotifyLaunchFailed", label: "A launch failed" },
  { key: "NotifyModerated", label: "An account was banned" },
  { key: "NotifyBatchFinished", label: "A launch batch finished" },
  { key: "NotifyMemoryClosed", label: "A client was closed for memory" },
];

/**
 * Alt ID Manager: Discord alerts (the upstream page is PRO and not in the
 * public source). Events go to the user's own webhook, a few seconds apart,
 * grouped in one message. No live status message or daily summary yet.
 */
export function ForkDiscordPage({ active, onLeave }: { active: boolean; onLeave: () => void }) {
  const t = useTr();
  const s = useSettings();
  const [testState, setTestState] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const { load } = s;
  useEffect(() => {
    if (active) void load();
  }, [active, load]);
  if (!active) return null;

  const url = s.get("Webhook", "Url", "");
  const urlOk = isDiscordWebhookUrl(url);

  async function sendTest() {
    if (!urlOk) {
      setTestState({ ok: false, text: t("Paste the webhook URL first.") });
      return;
    }
    setTesting(true);
    setTestState(null);
    try {
      await invoke("fork_webhook_test", { url: url.trim() });
      setTestState({ ok: true, text: t("Test message sent. Check the Discord channel.") });
    } catch (e) {
      setTestState({ ok: false, text: String(e) });
    } finally {
      setTesting(false);
    }
  }

  return (
    <PageShell
      title={t("Discord alerts")}
      onLeave={onLeave}
    >
      <div data-testid="fork-discord-page">
        <SettingsPane>
          <Toggle
            label="Send notifications to Discord"
            description="Off by default. When on, Alt ID Manager posts the events you pick below to your Discord webhook. This information leaves your PC."
            checked={s.getBool("Webhook", "Enabled")}
            onChange={(v) => s.setBool("Webhook", "Enabled", v)}
          />
          <TextField
            label="Webhook URL"
            value={url}
            onChange={(v) => s.set("Webhook", "Url", v.trim())}
            placeholder="https://discord.com/api/webhooks/..."
          />
          <div className="flex flex-wrap items-center gap-3 py-1">
            <Button size="sm" variant="secondary" onClick={() => void sendTest()} disabled={testing}>
              {t("Send test message")}
            </Button>
            {testState && (
              <span
                role="status"
                className={`text-[12px] ${testState.ok ? "text-emerald-400" : "text-red-400"}`}
                data-testid="fork-webhook-test-result"
              >
                {testState.text}
              </span>
            )}
          </div>

          <Divider />
          <SectionLabel>{t("What to send")}</SectionLabel>
          {EVENTS.map((event) => (
            <Toggle
              key={event.key}
              label={event.label}
              checked={s.getBool("Webhook", event.key)}
              onChange={(v) => s.setBool("Webhook", event.key, v)}
            />
          ))}

          <Divider />
          <Toggle
            label="Hide account names in messages"
            checked={s.getBool("Webhook", "MaskNames")}
            onChange={(v) => s.setBool("Webhook", "MaskNames", v)}
          />
          <Toggle
            label="Don't send notifications during quiet hours"
            checked={s.getBool("Webhook", "QuietHours")}
            onChange={(v) => s.setBool("Webhook", "QuietHours", v)}
          />
          {s.getBool("Webhook", "QuietHours") && (
            <>
              <TextField
                label="Quiet hours start"
                value={s.get("Webhook", "QuietStart", "23:00")}
                onChange={(v) => s.set("Webhook", "QuietStart", v)}
                placeholder="23:00"
                pattern={/[^0-9:]/g}
              />
              <TextField
                label="Quiet hours end"
                value={s.get("Webhook", "QuietEnd", "08:00")}
                onChange={(v) => s.set("Webhook", "QuietEnd", v)}
                placeholder="08:00"
                pattern={/[^0-9:]/g}
              />
            </>
          )}
        </SettingsPane>
      </div>
    </PageShell>
  );
}
