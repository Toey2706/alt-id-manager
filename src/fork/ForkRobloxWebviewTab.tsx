import { Globe } from "lucide-react";
import { useTr } from "../i18n/text";
import { useStore } from "../store";
import { Button } from "../components/ui/Button";
import { accountLabel } from "../utils/accountName";
import type { Account } from "../types";

/**
 * Alt ID Manager: the "Roblox website" tab of the game picker. Instead of a
 * page inside the app (the upstream one is PRO and not in the public source),
 * it opens roblox.com in the account's own browser window, already signed in
 * (`open_account_browser`, the free account browser).
 */
export function ForkRobloxWebviewTab({
  account,
}: {
  account: Account | null;
  launchAll?: unknown;
  onLaunchStarted?: () => void;
  goTo?: unknown;
  onGoToDone?: () => void;
}) {
  const t = useTr();
  const store = useStore();
  if (!account) {
    return <p className="p-4 text-[12.5px] theme-muted">{t("Select an account first")}</p>;
  }
  const name = accountLabel(account, store, account.UserID);
  return (
    <div className="p-4 flex flex-col gap-3 max-w-[560px]" data-testid="fork-roblox-web">
      <p className="text-[12.5px] theme-muted">roblox.com · {name}</p>
      <div>
        <Button variant="tinted" onClick={() => void store.openAccountBrowser(account.UserID)}>
          <Globe size={14} aria-hidden="true" />
          {t("Open in browser")} · {name}
        </Button>
      </div>
    </div>
  );
}
