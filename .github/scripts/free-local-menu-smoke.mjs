import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pickMainPage, SEED_SETTINGS, spawnApp } from "./boot-check.mjs";

const exe = path.resolve(process.argv[2]);
const profileRoot = path.resolve(process.argv[3]);
mkdirSync(profileRoot, { recursive: true });
const dataDir = mkdtempSync(path.join(profileRoot, "session-"));
writeFileSync(path.join(dataDir, "RAMSettings.ini"), SEED_SETTINGS + "ClearRobloxSignInBeforeLaunch=false\r\n");

const server = createServer().listen(0, "127.0.0.1");
await once(server, "listening");
const port = server.address().port;
await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
const child = spawnApp({ exe, port, dataDir });
const exited = once(child, "exit");
let socket;

async function waitFor(read, label, timeout = 45_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await read();
    if (result) return result;
    assert.equal(child.exitCode, null, `MultiAlt exited while waiting for ${label}`);
    await sleep(300);
  }
  throw new Error(`Waited too long for ${label}`);
}

try {
  const page = await waitFor(async () => {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1000) });
      return pickMainPage(await response.json());
    } catch {
      return undefined;
    }
  }, "isolated WebView2");
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });

  let nextId = 0;
  async function evaluate(expression) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        socket.removeEventListener("message", response);
        reject(new Error(`No WebView2 response for CDP request ${id}`));
      }, 5000);
      function response(event) {
        const message = JSON.parse(event.data);
        if (message.id !== id) return;
        clearTimeout(timeout);
        socket.removeEventListener("message", response);
        if (message.error || message.result?.exceptionDetails) {
          reject(new Error(JSON.stringify(message.error ?? message.result.exceptionDetails)));
        } else {
          resolve(message.result?.result?.value);
        }
      }
      socket.addEventListener("message", response);
      socket.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, returnByValue: true } }));
    });
  }

  async function clickButton(label) {
    return evaluate(`(() => {
      const button = [...document.querySelectorAll("button")].find(
        (item) => !item.disabled && item.innerText.trim().startsWith(${JSON.stringify(label)})
      );
      if (!button) return false;
      button.click();
      return true;
    })()`);
  }

  await waitFor(async () => {
    if (await clickButton("No Password (Device Key)")) {
      await waitFor(() => clickButton("Continue"), "device-key confirmation");
      return false;
    }
    if (await clickButton("Skip Walkthrough")) return false;
    return evaluate('Boolean(document.querySelector(\'[data-testid="nav-footer-actions"]\'))');
  }, "the navigation shell after any first-run prompts");

  for (const [key, heading] of [
    ["accounts", "Accounts"],
    ["session", "Session"],
    ["settings", "Settings"],
  ]) {
    const selector = `[data-nav="${key}"]`;
    await waitFor(() => evaluate(`(() => {
      const button = document.querySelector(${JSON.stringify(selector)});
      if (!button) return false;
      button.click();
      return true;
    })()`), `navigation to ${heading}`);
    await waitFor(() => evaluate(`(() => {
      const current = document.querySelector(${JSON.stringify(selector)});
      const rendered = [...document.querySelectorAll("h1,h2,[role=heading]")].some(
        (item) => item.innerText.trim() === ${JSON.stringify(heading)}
      );
      return current?.getAttribute("aria-current") === "page" && rendered;
    })()`), `${heading} content`);
    console.log(`free-local-smoke: OK ${heading}`);
  }
  console.log(`free-local-smoke: empty profile ${dataDir}`);
} finally {
  socket?.close();
  if (child.exitCode === null) child.kill();
  await Promise.race([exited.catch(() => {}), sleep(3000)]);
}
