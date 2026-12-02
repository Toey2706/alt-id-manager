import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Search, UsersRound } from "lucide-react";
import { useTr } from "../i18n/text";
import { useStore } from "../store";
import { PageShell } from "../components/pages/PageShell";
import { Button } from "../components/ui/Button";
import { accountLabel } from "../utils/accountName";

interface GroupResult {
  id: number;
  name: string;
  description: string;
  memberCount: number;
  publicEntryAllowed: boolean;
}

/**
 * Alt ID Manager: Groups. Search Roblox groups (`fork_groups_search`) and open
 * a group's page in the selected account's browser, already signed in. The
 * person clicks Join there; the app never joins groups by itself.
 */
export function ForkGroupsPage({ active, onLeave }: { active: boolean; onLeave: () => void }) {
  const t = useTr();
  const store = useStore();
  const [keyword, setKeyword] = useState("");
  const [results, setResults] = useState<GroupResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!active) return null;

  const account = store.selectedAccounts[0] ?? null;

  async function search() {
    setBusy(true);
    setError(null);
    try {
      setResults(await invoke<GroupResult[]>("fork_groups_search", { keyword }));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function openGroup(groupId: number) {
    if (!account) return;
    try {
      await invoke("open_account_browser", { userId: account.UserID, groupId });
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <PageShell title={t("Groups")} onLeave={onLeave} dataTour="groups-page" tour="groups">
      <div data-testid="fork-groups-page" className="flex flex-col gap-3 max-w-[760px]">
        <form
          data-tour="groups-search"
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void search();
          }}
        >
          <input
            className="sidebar-input flex-1"
            aria-label={t("Search")}
            placeholder={t("Search")}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <Button size="sm" variant="tinted" type="submit" disabled={busy || keyword.trim().length < 2}>
            <Search size={13} aria-hidden="true" />
            {busy ? t("Checking...") : t("Search")}
          </Button>
        </form>
        <p className="text-[12px] theme-muted">
          {account ? accountLabel(account, store, account.UserID) : t("Select an account first")}
        </p>
        {error && <p className="text-red-400 text-[12px]">{error}</p>}
        <ul className="flex flex-col gap-2" data-tour="groups-results">
          {results.map((g) => (
            <li key={g.id} className="flex items-start justify-between gap-3 rounded-lg border theme-border px-3 py-2">
              <span className="min-w-0">
                <span className="font-medium flex items-center gap-1.5">
                  <UsersRound size={13} aria-hidden="true" />
                  {g.name}
                </span>
                <span className="block theme-muted text-[11.5px]">
                  {g.memberCount.toLocaleString()} · {g.publicEntryAllowed ? t("Public") : t("Private")}
                </span>
                {g.description && <span className="block theme-muted text-[11.5px] line-clamp-2">{g.description}</span>}
              </span>
              <Button size="sm" variant="secondary" disabled={!account} onClick={() => void openGroup(g.id)}>
                {t("Open in browser")}
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </PageShell>
  );
}
