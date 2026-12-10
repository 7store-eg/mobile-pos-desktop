const { app, BrowserWindow, Menu, shell, dialog } = require("electron");
const path = require("path");

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 1024, minHeight: 680,
    title: "نظام إدارة المحل - موبايلات",
    backgroundColor: "#0f172a",
    show: false,
    autoHideMenuBar: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  win.loadFile(path.join(__dirname, "../dist/index.html"));
  win.once("ready-to-show", () => win.show());

  // keep everything inside the app; links open in the normal browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("file://")) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
  });

  // Ctrl+P / menu print goes to the real Windows print dialog
  win.webContents.on("before-input-event", (e, input) => {
    if ((input.control || input.meta) && input.key.toLowerCase() === "p" && input.type === "keyDown") {
      e.preventDefault();
      win.webContents.print({ silent: false, printBackground: true }, () => {});
    }
    if (input.key === "F5" || ((input.control || input.meta) && input.key.toLowerCase() === "r")) {
      e.preventDefault();
      win.webContents.reload();
    }
  });

  const menu = Menu.buildFromTemplate([
    {
      label: "التطبيق",
      submenu: [
        { label: "إعادة تحميل", accelerator: "CmdOrCtrl+R", click: () => win && win.webContents.reload() },
        { label: "تكبير", role: "zoomIn" },
        { label: "تصغير", role: "zoomOut" },
        { label: "الحجم الطبيعي", role: "resetZoom" },
        { type: "separator" },
        { label: "ملء الشاشة", role: "togglefullscreen" },
        { type: "separator" },
        { label: "خروج", role: "quit" },
      ],
    },
    {
      label: "طباعة",
      submenu: [
        { label: "طباعة", accelerator: "CmdOrCtrl+P", click: () => win && win.webContents.print({ silent: false, printBackground: true }, () => {}) },
      ],
    },
    {
      label: "مساعدة",
      submenu: [
        { label: "عن البرنامج", click: () => dialog.showMessageBox(win, { type: "info", title: "نظام إدارة المحل - موبايلات", message: "نظام إدارة المحل - موبايلات", detail: "النسخة " + app.getVersion() + "\nالبيانات محفوظة على هذا الجهاز وبتتزامن في الخلفية." }) },
      ],
    },
  ]);
  Menu.setApplicationMenu(menu);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(createWindow);
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
}
