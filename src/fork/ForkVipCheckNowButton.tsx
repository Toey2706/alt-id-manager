import { invoke } from "@tauri-apps/api/core";
import { useTr } from "../i18n/text";
import { useStore } from "../store";
import { useFavorites } from "../components/server-list/useFavorites";
import {
  mergeVipLinkResults,
  savedVipLinks,
  setVipLinkChecks,
  useVipLinkChecks,
  type VipLinkCheck,
} from "../components/server-list/vipLinkChecks";

/**
 * Alt ID Manager: "Check links" in the favorites' VIP list
 * (commands/fork_vip.rs, `check_vip_links`). Uses the selected account, or
 * the first valid one, to ask Roblox about every saved VIP link. Only share
 * links can be checked; classic private server links get no badge.
 */
export function ForkVipCheckNowButton() {
  const t = useTr();
  const store = useStore();
  const { favorites } = useFavorites();
  const { checking } = useVipLinkChecks();

  const account =
    store.selectedAccounts.find((a) => a.Valid) ?? store.accounts.find((a) => a.Valid) ?? null;

  async function check() {
    const links = savedVipLinks(favorites);
    if (!account || links.length === 0 || checking) return;
    setVipLinkChecks({ checking: true, hasAccount: true });
    try {
      const results = await invoke<VipLinkCheck[]>("check_vip_links", { userId: account.UserID, links });
      mergeVipLinkResults(results ?? []);
    } catch (e) {
      store.addToast(String(e), "error");
    } finally {
      setVipLinkChecks({ checking: false });
    }
  }

  return (
    <button
      type="button"
      data-testid="vip-check-now"
      className="gl-vip-check-now"
      disabled={!account || checking}
      onClick={() => void check()}
      title={t("Check automatically whether these links still work")}
    >
      {checking ? t("Checking...") : t("Check links")}
    </button>
  );
}
