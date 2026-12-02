import type { TourStep } from "../components/tour/tours";

/**
 * Alt ID Manager: the walkthrough steps for what this app added. They are
 * merged into the tours of each screen (components/tour/tours.ts). Their text
 * is English with a Thai version below; other languages show the English
 * (the shared catalogs need every language filled before a key can be added).
 */

const tour = (name: string) => `[data-tour='${name}']`;
const inside = (root: string, name: string) => `${tour(root)} ${tour(name)}`;

export const FORK_ACCOUNTS_STEPS: TourStep[] = [
  {
    id: "fork-account-panel",
    title: "One account, up close",
    description:
      "Select one account to open its panel. Checks has Check account (session, bans and terms in one click). Launch Exceptions gives this account its own FPS, volume, graphics, window and FastFlags.",
    targets: [tour("launch-sidebar"), tour("accounts-list")],
  },
];

export const FORK_SESSION_STEPS: TourStep[] = [
  {
    id: "fork-row-chips",
    title: "Memory and CPU per account",
    description:
      "Each account in game has a memory chip (how much it uses, and its limit) and a CPU chip (priority and a CPU cap). Click a chip to change it for that account.",
    targets: [inside("session-page", "session-in-game")],
  },
  {
    id: "fork-while-you-play",
    title: "While you play",
    description:
      "Defaults for every client: memory limit, free memory and mute the windows you are not using, restart clients that leak memory, CPU priority and CPU limit.",
    targets: [inside("session-page", "session-fork-resources"), tour("session-summary")],
  },
  {
    id: "fork-history",
    title: "History and drop report",
    description:
      "History lists every game session with each account's time and drops. Drop report shows why accounts dropped, when, and what helps.",
    targets: [inside("session-page", "session-tab-history"), inside("session-page", "session-tab-drops")],
  },
];

export const FORK_AFK_TABS_DESCRIPTION =
  "AFK clicks press a key so Roblox does not kick you. Auto Rejoin reopens the game on a timer.";

export const FORK_AFK_STEPS: TourStep[] = [
  {
    id: "fork-rejoin-drop-only",
    title: "Auto Rejoin: only after a drop",
    description:
      "Turn on Only after a drop and Auto Rejoin stops reopening games on a timer. Open windows keep playing; an account is rejoined only when it drops or Roblox closes.",
    targets: [inside("afk-page", "afk-rejoin-drop-only"), inside("afk-page", "afk-rejoin-server")],
  },
  {
    id: "fork-rejoin-version",
    title: "Auto Rejoin: Roblox version",
    description:
      "Pick which installed Roblox version Auto Rejoin opens. Use default keeps each account's own version. An outdated version opens the current Roblox instead.",
    targets: [inside("afk-page", "afk-rejoin-version"), inside("afk-page", "afk-rejoin-server")],
  },
];

export const FORK_WINDOWS_STEPS: TourStep[] = [
  {
    id: "fork-best-size",
    title: "Best size for each monitor",
    description:
      "Turn it on and the grid gives every window the largest size that still fits all of them on your monitors.",
    targets: [tour("windows-size")],
  },
];

export const FORK_AVATARS_STEPS: TourStep[] = [
  {
    id: "fork-avatars-save",
    title: "Save a look",
    description: "Pick an account, give the look a name and click Save. It saves what that account is wearing now.",
    targets: [tour("avatars-save")],
  },
  {
    id: "fork-avatars-apply",
    title: "Put it on other accounts",
    description:
      "Select accounts in your list, then click Apply on a saved look. Each account wears only the items it already owns; nothing is bought.",
    targets: [tour("avatars-list"), tour("avatars-save")],
  },
];

export const FORK_GROUPS_STEPS: TourStep[] = [
  {
    id: "fork-groups-search",
    title: "Find a group",
    description: "Type at least 2 letters and press Search.",
    targets: [tour("groups-search")],
  },
  {
    id: "fork-groups-open",
    title: "Join it yourself",
    description:
      "Select an account in your list, then Open in browser. The group page opens signed in as that account: click Join there. Alt ID Manager never joins groups for you.",
    targets: [tour("groups-results"), tour("groups-search")],
  },
];

export const FORK_SETTINGS_STEPS: TourStep[] = [
  {
    id: "fork-settings-new",
    title: "What Alt ID Manager adds",
    description:
      "Optimization has the memory, CPU and background window defaults and the ready-made graphics profiles. Privacy can hide the app from recordings. App has the overlay (Ctrl+Shift+O). Backups saves and restores everything. Discord alerts has its own page in the menu.",
    targets: [tour("settings-sections")],
  },
];

/** Thai for the steps above (and the AFK tabs line). */
export const FORK_TOUR_TH: Record<string, string> = {
  "Auto Rejoin: only after a drop": "Auto Rejoin: เฉพาะตอนหลุด",
  "Turn on Only after a drop and Auto Rejoin stops reopening games on a timer. Open windows keep playing; an account is rejoined only when it drops or Roblox closes.":
    "เปิด \"เฉพาะตอนหลุด\" แล้ว Auto Rejoin จะเลิกปิด-เปิดเกมตามรอบเวลา หน้าต่างที่เปิดอยู่เล่นต่อได้ และจะเข้าเกมใหม่เฉพาะบัญชีที่หลุดหรือ Roblox ปิดไป",
  "Only after a drop": "เฉพาะตอนหลุด",
  "On": "เปิด",
  "Keeps existing clients open and rejoins when a connection fails or the client crashes.":
    "เปิดหน้าต่างเกมที่มีอยู่ค้างไว้ และเข้าเกมใหม่เมื่อการเชื่อมต่อหลุดหรือเกมแครช",
  "Applies the next time you turn on Auto Rejoin. Clients of other accounts are never touched.":
    "มีผลตอนเปิด Auto Rejoin ครั้งถัดไป และไม่แตะหน้าต่างของบัญชีอื่น",
  "Two ways to stay in game": "สองวิธีให้บัญชีอยู่ในเกม",
  "One account, up close": "ดูบัญชีเดียวแบบละเอียด",
  "Select one account to open its panel. Checks has Check account (session, bans and terms in one click). Launch Exceptions gives this account its own FPS, volume, graphics, window and FastFlags.":
    "เลือกบัญชีเดียวเพื่อเปิดแผงของบัญชีนั้น ในส่วน Checks มีปุ่ม \"ตรวจสอบบัญชี\" เช็กเซสชัน การแบน และข้อกำหนดในคลิกเดียว ส่วน Launch Exceptions ตั้ง FPS เสียง กราฟิก หน้าต่าง และ FastFlags ของบัญชีนี้แยกได้",
  "Memory and CPU per account": "RAM และ CPU รายบัญชี",
  "Each account in game has a memory chip (how much it uses, and its limit) and a CPU chip (priority and a CPU cap). Click a chip to change it for that account.":
    "แต่ละบัญชีที่อยู่ในเกมมีชิป RAM (ใช้อยู่เท่าไรและขีดจำกัด) และชิป CPU (ลำดับความสำคัญและเพดาน CPU) กดที่ชิปเพื่อเปลี่ยนเฉพาะบัญชีนั้น",
  "While you play": "ขณะที่เล่น",
  "Defaults for every client: memory limit, free memory and mute the windows you are not using, restart clients that leak memory, CPU priority and CPU limit.":
    "ค่ากลางของทุกไคลเอนต์: ขีดจำกัด RAM, คืน RAM และปิดเสียงหน้าต่างที่ไม่ได้ใช้, รีสตาร์ทไคลเอนต์ที่ RAM โตผิดปกติ, ลำดับความสำคัญ CPU และเพดาน CPU",
  "History and drop report": "ประวัติและรายงานการหลุด",
  "History lists every game session with each account's time and drops. Drop report shows why accounts dropped, when, and what helps.":
    "History แสดงทุกเซสชันพร้อมเวลาเล่นและการหลุดของแต่ละบัญชี Drop report บอกว่าบัญชีหลุดเพราะอะไร เมื่อไร และควรแก้อย่างไร",
  "AFK clicks press a key so Roblox does not kick you. Auto Rejoin reopens the game on a timer.":
    "AFK clicks กดปุ่มให้เป็นระยะเพื่อไม่ให้ Roblox เตะออก Auto Rejoin เปิดเกมใหม่ตามรอบเวลา",
  "Auto Rejoin: Roblox version": "Auto Rejoin: เวอร์ชัน Roblox",
  "Pick which installed Roblox version Auto Rejoin opens. Use default keeps each account's own version. An outdated version opens the current Roblox instead.":
    "เลือกเวอร์ชัน Roblox ที่ติดตั้งไว้ให้ Auto Rejoin ใช้เปิดเกม \"ใช้ค่าเริ่มต้น\" จะใช้เวอร์ชันของแต่ละบัญชีเหมือนเดิม ถ้าเวอร์ชันที่เลือกเก่ากว่าปัจจุบัน แอปจะเปิด Roblox เวอร์ชันปัจจุบันแทน",
  "Best size for each monitor": "ขนาดที่ดีที่สุดของแต่ละจอ",
  "Turn it on and the grid gives every window the largest size that still fits all of them on your monitors.":
    "เปิดแล้วกริดจะให้ทุกหน้าต่างได้ขนาดใหญ่ที่สุดที่ยังวางได้ครบบนจอที่เลือก",
  "Save a look": "บันทึกชุด",
  "Pick an account, give the look a name and click Save. It saves what that account is wearing now.":
    "เลือกบัญชี ตั้งชื่อชุด แล้วกดบันทึก แอปจะเก็บชุดที่บัญชีนั้นใส่อยู่ตอนนี้",
  "Put it on other accounts": "ใส่ให้บัญชีอื่น",
  "Select accounts in your list, then click Apply on a saved look. Each account wears only the items it already owns; nothing is bought.":
    "เลือกบัญชีในรายการ แล้วกด Apply ที่ชุดที่บันทึกไว้ แต่ละบัญชีจะใส่ได้เฉพาะของที่มีอยู่แล้ว แอปไม่ซื้ออะไรให้",
  "Find a group": "ค้นหากลุ่ม",
  "Type at least 2 letters and press Search.": "พิมพ์อย่างน้อย 2 ตัวอักษรแล้วกด Search",
  "Join it yourself": "กด Join เอง",
  "Select an account in your list, then Open in browser. The group page opens signed in as that account: click Join there. Alt ID Manager never joins groups for you.":
    "เลือกบัญชีในรายการ แล้วกด Open in browser หน้ากลุ่มจะเปิดขึ้นโดยล็อกอินเป็นบัญชีนั้นอยู่แล้ว ให้กด Join ที่หน้านั้น Alt ID Manager จะไม่กด Join ให้เอง",
  "What Alt ID Manager adds": "สิ่งที่ Alt ID Manager เพิ่มเข้ามา",
  "Optimization has the memory, CPU and background window defaults and the ready-made graphics profiles. Privacy can hide the app from recordings. App has the overlay (Ctrl+Shift+O). Backups saves and restores everything. Discord alerts has its own page in the menu.":
    "Optimization มีค่ากลางของ RAM, CPU, หน้าต่างพื้นหลัง และชุดกราฟิกสำเร็จรูป Privacy ซ่อนแอปจากการบันทึกจอได้ App มี Overlay (Ctrl+Shift+O) Backups สำรองและกู้คืนข้อมูลทั้งหมด ส่วนการแจ้งเตือน Discord มีหน้าของตัวเองในเมนู",
};

/** The fork's own wording for a tour line, in the app's language, or `null`. */
export function forkTourText(text: string, language: string): string | null {
  if (!(text in FORK_TOUR_TH) && !FORK_TOUR_KEYS.has(text)) return null;
  if (language.toLowerCase().startsWith("th")) return FORK_TOUR_TH[text] ?? text;
  return text;
}

const FORK_TOUR_KEYS = new Set(Object.keys(FORK_TOUR_TH));
