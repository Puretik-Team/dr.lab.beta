// Must run before anything else requires src/config/apiUrl.js, so
// process.env.API_URL is populated in the main process. No-op (silently
// does nothing) in packaged builds where .env is intentionally excluded —
// apiUrl.js falls back to its hardcoded default in that case.
require("dotenv").config();

const path = require("path");
const { app, BrowserWindow, dialog, ipcMain, net } = require("electron");
const { autoUpdater } = require("electron-updater");
const express = require("express");
const Cors = require("cors");
const os = require("os");
const isDev = require("electron-is-dev");
const log = require("electron-log");

log.transports.file.level = "info";

require("./src/control/main");
const { API_URL } = require("./src/config/apiUrl");
const { createForcedUpdate } = require("./src/control/forcedUpdate");

// Windows only: there is no macOS release feed, so a locked Mac would have nothing to install.
const forcedUpdate =
  !isDev && process.platform === "win32"
    ? createForcedUpdate({
        version: app.getVersion(),
        file: path.join(app.getPath("userData"), "forced-update.json"),
        updater: autoUpdater,
        log,
        onChange: (state) => win?.webContents.send("forced-update", state),
        fetchMinVersion: async () => {
          const res = await net.fetch(`${API_URL}/app/version`, { signal: AbortSignal.timeout(10000) });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return (await res.json()).minVersion;
        },
      })
    : null;
ipcMain.handle("forced-update-state", () => forcedUpdate?.getState());
ipcMain.on("forced-update-retry", () => forcedUpdate?.check());
ipcMain.on("forced-update-install", () => autoUpdater.quitAndInstall());

let win;
let splash;
function createWindow() {
  // Create the browser window.
  win = new BrowserWindow({
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      devTools: true,
      allowRendererProcessReuse: false,
    },
    autoHideMenuBar: true,
    width: 1400,
    height: 800,
    minWidth: 1024,
    minHeight: 750,
    maxWidth: 1920,
    maxHeight: 1080,
    show: false,
    frame: false,
  });
  splash = new BrowserWindow({
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      devTools: false,
      allowRendererProcessReuse: false,
      nativeWindowOpen: true,
    },
    autoHideMenuBar: true,
    width: 500,
    height: 500,
    minWidth: 500,
    minHeight: 500,
    show: true,
    frame: false,
  });

  if (isDev) {
    win.loadURL("http://localhost:3001");
    splash.loadFile("./splash.html");
  } else {
    win.loadFile("./dist/index.html");
    splash.loadFile("./dist/splash.html");
  }

  const server = express();
  server.use(Cors());
  server.use(express.static(path.join(app.getPath("userData"))));
  // Different port for serving static files. An unhandled 'error' here (e.g.
  // EADDRINUSE from a leftover instance still holding the port) would
  // otherwise be an uncaught exception in the main process.
  server.listen(3009).on("error", (err) => {
    log.error("[STATIC SERVER] failed to listen on port 3009:", err.message);
  });

  // win.loadFile("./dist/index.html");
  // splash.loadFile("./dist/splash.html");

  // win.loadURL(
  //   isDev
  //     ? `http://localhost:1234/`
  //     : `file://${path.join(__dirname, "../dist/index.html")}`
  // );

  // splash.loadURL(
  //   isDev
  //     ? `file://${path.join(__dirname, "./splash.html")}`
  //     : `file://${path.join(__dirname, "../dist/splash.html")}`
  // );

  ipcMain.on("minimize-window", () => {
    if (win) win.minimize();
  });

  ipcMain.on("maximize-window", () => {
    if (win) {
      if (win.isMaximized()) {
        win.unmaximize();
      } else {
        win.maximize();
      }
    }
  });

  // macOS's version of "maximize" for a frameless window is real fullscreen
  // (the green traffic light's behavior), not a windowed maximize.
  ipcMain.on("toggle-fullscreen", () => {
    if (win) win.setFullScreen(!win.isFullScreen());
  });

  ipcMain.on("close-window", () => {
    if (win) win.close();
  });

  win.once("ready-to-show", () => {
    splash.close();
    win.maximize(); 
    win.show();
    win.webContents.send("hello");

    if (!isDev) {
      // Configure the feed URL for GitHub Releases
      const isMac = os.platform() === "darwin";
      
      // Configure autoUpdater settings
      autoUpdater.autoDownload = false; // Don't auto-download, let user confirm first
      autoUpdater.autoInstallOnAppQuit = true;
      
      autoUpdater.setFeedURL({
        provider: "generic",
        url: `https://drlab.us-east-1.linodeobjects.com/release/${isMac ? "mac" : "win"}`,
      });
      
      log.info(`Current app version: ${app.getVersion()}`);
      log.info(`Checking for updates at: https://drlab.us-east-1.linodeobjects.com/release/${isMac ? "mac" : "win"}`);
    }

    autoUpdater.on("checking-for-update", () => {
      log.info("Checking for update...");
      win.webContents.send("checking-for-update");
    });

    autoUpdater.on("update-available", (info) => {
      log.info("Update available:", info);
      log.info(`New version: ${info.version}, Current version: ${app.getVersion()}`);
      win.webContents.send("update-available", info);
      if (forcedUpdate?.isWanted()) return; // the "Update required" window takes over
      
      // Ask user if they want to download
      const options = {
        type: "info",
        buttons: ["Download", "Later"],
        title: "Update Available",
        message: `A new version (${info.version}) is available. Current version: ${app.getVersion()}. Do you want to download it now?`,
      };
      
      dialog.showMessageBox(null, options).then(({ response }) => {
        if (response === 0) {
          autoUpdater.downloadUpdate();
        }
      });
    });

    autoUpdater.on("update-not-available", (info) => {
      log.info("Update not available:", info);
      log.info(`Current version ${app.getVersion()} is up to date`);
      win.webContents.send("update-not-available", info);
    });

    autoUpdater.on("download-progress", (progressObj) => {
      let logMessage = "Download speed: " + progressObj.bytesPerSecond;
      logMessage = logMessage + " - Downloaded " + progressObj.percent + "%";
      logMessage = logMessage + " (" + progressObj.transferred + "/" + progressObj.total + ")";
      log.info(logMessage);
      win.webContents.send("download-progress", progressObj);
    });

    autoUpdater.on("update-downloaded", () => {
      log.info("Update downloaded");
      win.webContents.send("update-downloaded");
      if (forcedUpdate?.isWanted()) return;
      const options = {
        type: "info",
        buttons: ["Restart", "Later"],
        title: "Update Available",
        message:
          "A new version has been downloaded. Restart now to apply the update?",
      };
      dialog.showMessageBox(null, options).then(({ response }) => {
        if (response === 0) {
          autoUpdater.quitAndInstall();
        } else {
          log.info("User chose to update later.");
        }
      });
    });

    autoUpdater.on("error", (err) => {
      log.error("Update error:", err);
      win.webContents.send("update-err", err);
    });

    // After the listeners above, so none of their events are missed.
    if (forcedUpdate) forcedUpdate.start();
    else if (!isDev) autoUpdater.checkForUpdates();
  });

  win.on("closed", function () {
    win = null;
    app.quit();
  });
}
//test
app.on("ready", createWindow);
app.on("window-all-closed", function () {
  app.quit();
});

app.on("activate", function () {
  if (win === null) {
    createWindow();
  }
});

app.whenReady(() => {
  app.allowRendererProcessReuse = false;
});
