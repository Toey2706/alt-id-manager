import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Shirt, Trash2 } from "lucide-react";
import { useTr } from "../i18n/text";
import { useStore } from "../store";
import { PageShell } from "../components/pages/PageShell";
import { Button } from "../components/ui/Button";
import { Select } from "../components/ui/Select";
import { accountLabel } from "../utils/accountName";

interface SavedAvatar {
  id: string;
  name: string;
  fromUserId: number;
  savedAt: number;
  avatar: { assets?: unknown[] };
}

interface WearResult {
  userId: number;
  ok: boolean;
  refused: number[];
  error: string | null;
}

/**
 * Alt ID Manager: Avatars. Save the avatar an account wears now, then dress
 * the selected accounts with it (commands/fork_avatars.rs). Only items each
 * account owns are worn; nothing is bought.
 */
export function ForkAvatarsPage({ active, onLeave }: { active: boolean; onLeave: () => void }) {
  const t = useTr();
  const store = useStore();
  const [avatars, setAvatars] = useState<SavedAvatar[]>([]);
  const [fromId, setFromId] = useState<string>("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function reload() {
    try {
      setAvatars(await invoke<SavedAvatar[]>("fork_avatars_list"));
    } catch (e) {
      setMessage(String(e));
    }
  }

  useEffect(() => {
    if (active) void reload();
  }, [active]);

  if (!active) return null;

  const accounts = store.accounts;
  const targets = store.selectedAccounts;
  const nameOf = (id: number) => accountLabel(accounts.find((a) => a.UserID === id), store, id);

  async function save() {
    const userId = Number(fromId);
    if (!userId) return;
    setBusy(true);
    setMessage(null);
    try {
      await invoke("fork_avatar_save_from_account", { userId, name });
      setName("");
      await reload();
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function wear(avatar: SavedAvatar) {
    if (targets.length === 0) return;
    setBusy(true);
    setMessage(t("Checking..."));
    try {
      const results = await invoke<WearResult[]>("fork_avatar_wear", { id: avatar.id, userIds: targets.map((a) => a.UserID) });
      const done = results.filter((r) => r.ok).length;
      const lines = results
        .filter((r) => !r.ok || r.refused.length > 0)
        .map((r) => `${nameOf(r.userId)}: ${r.error ?? `${r.refused.length} item(s) not owned`}`);
      setMessage([`${done}/${results.length} ✓`, ...lines].join("\n"));
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(avatar: SavedAvatar) {
    await invoke("fork_avatar_delete", { id: avatar.id }).catch(() => {});
    await reload();
  }

  return (
    <PageShell title={t("Avatars")} onLeave={onLeave} dataTour="avatars-page" tour="avatars">
      <div data-testid="fork-avatars-page" className="flex flex-col gap-4 max-w-[760px]">
        <section className="flex flex-wrap items-end gap-2" data-tour="avatars-save">
          <label className="flex flex-col gap-1 text-[12px]">
            <span className="theme-muted">{t("Account")}</span>
            <Select
              ariaLabel={t("Account")}
              value={fromId}
              onChange={setFromId}
              options={[{ value: "", label: "—" }, ...accounts.map((a) => ({ value: String(a.UserID), label: nameOf(a.UserID) }))]}
            />
          </label>
          <label className="flex flex-col gap-1 text-[12px]">
            <span className="theme-muted">{t("Name")}</span>
            <input className="sidebar-input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </label>
          <Button size="sm" variant="tinted" disabled={busy || !fromId} onClick={() => void save()}>
            <Shirt size={13} aria-hidden="true" />
            {t("Save")}
          </Button>
        </section>

        <p className="text-[12px] theme-muted">
          {targets.length === 1 ? t("1 account") : t("{{count}} accounts", { count: targets.length })} ·{" "}
          {t("Selected")}
        </p>

        <ul className="flex flex-col gap-2" data-tour="avatars-list">
          {avatars.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 rounded-lg border theme-border px-3 py-2">
              <span className="min-w-0">
                <span className="font-medium">{a.name}</span>
                <span className="theme-muted text-[12px] ms-2">
                  {nameOf(a.fromUserId)} · {a.avatar.assets?.length ?? 0} items
                </span>
              </span>
              <span className="flex items-center gap-1.5 shrink-0">
                <Button size="sm" variant="secondary" disabled={busy || targets.length === 0} onClick={() => void wear(a)}>
                  {t("Apply")}
                </Button>
                <Button size="sm" variant="ghost" iconOnly aria-label={t("Delete")} onClick={() => void remove(a)}>
                  <Trash2 size={13} />
                </Button>
              </span>
            </li>
          ))}
        </ul>
        {message && (
          <pre role="status" className="whitespace-pre-wrap text-[12px] theme-muted">
            {message}
          </pre>
        )}
      </div>
    </PageShell>
  );
}
