const { BrowserWindow, ipcMain, screen } = require("electron");
const log = require("electron-log");

// The Wayl checkout, shown in a window inside Dr.Lab instead of the system browser.
//
// The page is a third-party website, so this window is locked down — unlike the app's own window
// (nodeIntegration on): no Node, isolated context, sandboxed, and its own throwaway session (no cookies
// shared with the app, nothing kept after it closes).
//
// Renderer: ipcRenderer.invoke("open-payment-window", url) → resolves once the window is done:
//   { reason: "returned", referenceId }  Wayl sent the payer back to our return page (paid or not)
//   { reason: "closed" }                 the payer closed the window, or the app cancelled it
//
// ipcRenderer.invoke("close-payment-window") closes it from the app (the "cancel payment" button).
// Either way the renderer then asks the API for the payment's status — this window never decides it.

// Wayl redirects here when the checkout ends (see dr.lab-apiV2 routers/payment.js).
const RETURN_PATH = "/api/payment/wayl/return";

let current = null; // one checkout window at a time

const isReturnUrl = (url) => {
  try {
    return new URL(url).pathname.replace(/\/+$/, "").endsWith(RETURN_PATH);
  } catch (e) {
    return false;
  }
};

const isWebUrl = (url) => /^https?:\/\//i.test(String(url || ""));

ipcMain.handle("open-payment-window", async (event, url) => {
  if (!/^https:\/\//i.test(String(url || ""))) throw new Error("Invalid payment URL");

  // A second click while one is open just brings the existing window forward.
  if (current && !current.isDestroyed()) {
    current.focus();
    return { reason: "already-open" };
  }

  const parent = BrowserWindow.fromWebContents(event.sender) || undefined;
  // Big enough for the whole checkout without scrolling, but never past the screen it opens on.
  const area = (parent ? screen.getDisplayMatching(parent.getBounds()) : screen.getPrimaryDisplay()).workArea;
  const width = Math.min(760, Math.round(area.width * 0.9));
  const height = Math.min(1000, Math.round(area.height * 0.92));
  const win = new BrowserWindow({
    parent,
    // On macOS a modal child is a sheet: no title bar and no close button, so the payer can't back out.
    // There it's a normal window above the app; on Windows/Linux a real modal window (with its own ✕).
    modal: !!parent && process.platform !== "darwin",
    width,
    height,
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    minWidth: 460,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    minimizable: false,
    fullscreenable: false,
    title: "Dr.Lab — الدفع",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      partition: "wayl-checkout", // in-memory: no "persist:" prefix
      devTools: false,
    },
  });
  current = win;

  return new Promise((resolve) => {
    let result = { reason: "closed" };
    let finished = false;

    const finish = (r) => {
      if (finished) return;
      finished = true;
      result = r;
      if (!win.isDestroyed()) win.close();
    };

    // Catch the redirect back to our return page before it loads: the app checks the status itself.
    const onNavigate = (e, target) => {
      if (isReturnUrl(target)) {
        e.preventDefault();
        let referenceId = null;
        try {
          referenceId = (new URL(target).searchParams.get("referenceId") || "").split("/")[0] || null;
        } catch (err) {}
        log.info("[PAYMENT] checkout returned", { referenceId });
        finish({ reason: "returned", referenceId });
        return;
      }
      // Stay on the web: no file://, no custom schemes.
      if (!isWebUrl(target)) e.preventDefault();
    };
    win.webContents.on("will-navigate", onNavigate);
    win.webContents.on("will-redirect", onNavigate);

    // Popups (some card / 3-D Secure steps open one): a small window of their own on top of the checkout,
    // locked down the same way and in the same throwaway session. The checkout page stays alive underneath,
    // so the bank's page can report back to it (window.opener). Closed with the checkout window.
    const popupHandler = ({ url: target }) => {
      if (!isWebUrl(target)) return { action: "deny" };
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          parent: win,
          modal: false,
          width: Math.min(560, width),
          height: Math.min(760, height),
          autoHideMenuBar: true,
          minimizable: false,
          fullscreenable: false,
          title: "Dr.Lab — الدفع",
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            partition: "wayl-checkout",
            devTools: false,
          },
        },
      };
    };
    win.webContents.setWindowOpenHandler(popupHandler);
    win.webContents.on("did-create-window", (popup) => {
      // Same rules inside the popup: web pages only, and a redirect to our return page ends the checkout.
      popup.webContents.on("will-navigate", onNavigate);
      popup.webContents.on("will-redirect", onNavigate);
      popup.webContents.setWindowOpenHandler(popupHandler);
      popup.on("page-title-updated", (e) => e.preventDefault());
    });

    win.webContents.on("did-fail-load", (e, code, desc, failedUrl, isMainFrame) => {
      if (isMainFrame && code !== -3) log.warn("[PAYMENT] checkout failed to load", { code, desc });
    });

    win.once("ready-to-show", () => win.show());
    // Keep our title (the page would otherwise replace it with its own).
    win.on("page-title-updated", (e) => e.preventDefault());
    win.on("closed", () => {
      if (current === win) current = null;
      resolve(result);
    });

    win.loadURL(url).catch((err) => log.warn("[PAYMENT] loadURL", err?.message));
  });
});

ipcMain.handle("close-payment-window", () => {
  if (current && !current.isDestroyed()) current.close();
  return true;
});
