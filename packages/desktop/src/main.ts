// JUKELAB desktop shell. The game itself is the web build
// (packages/web/dist); this process only hosts it in a window.
// Data Dragon icons/splash load over HTTPS at runtime exactly as in
// the browser and persist in Chromium's HTTP cache under userData,
// so repeat launches work offline. Nothing Riot-owned is bundled.

import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, Menu, session, shell } from 'electron';
import type { MenuItemConstructorOptions } from 'electron';

const REPO_URL = 'https://github.com/Reim-developer/jukelab';
const PLAY_URL = 'https://reim-developer.github.io/jukelab/';
const SMOKE = process.env.JUKELAB_SMOKE === '1';
const SMOKE_OFFLINE = SMOKE && process.env.JUKELAB_SMOKE_OFFLINE === '1';

// Test/dev hook: point userData (and thus the HTTP cache) at a
// throwaway profile. Used by the offline smoke test.
if (process.env.JUKELAB_USER_DATA) {
  app.setPath('userData', process.env.JUKELAB_USER_DATA);
}

if (process.platform === 'win32') {
  app.setAppUserModelId('dev.reim.jukelab');
}

// Software rendering keeps capturePage reliable under xvfb in CI;
// real launches keep GPU acceleration.
if (SMOKE) {
  app.disableHardwareAcceleration();
}

let mainWindow: BrowserWindow | null = null;

function indexHtmlPath(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'web', 'index.html')
    : path.join(__dirname, '..', '..', 'web', 'dist', 'index.html');
}

function buildMenu(): Menu {
  const isMac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          } as MenuItemConstructorOptions,
        ]
      : []),
    {
      label: 'File',
      submenu: [isMac ? { role: 'close' } : { role: 'quit' }],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        {
          label: 'Toggle Full Screen',
          accelerator: isMac ? 'Ctrl+Command+F' : 'F11',
          click: (_item, win) => {
            if (win instanceof BrowserWindow) {
              win.setFullScreen(!win.isFullScreen());
            }
          },
        },
        ...(app.isPackaged
          ? []
          : [
              { type: 'separator' } as MenuItemConstructorOptions,
              { role: 'toggleDevTools' } as MenuItemConstructorOptions,
            ]),
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac
          ? [
              { type: 'separator' } as MenuItemConstructorOptions,
              { role: 'front' } as MenuItemConstructorOptions,
            ]
          : [{ role: 'close' } as MenuItemConstructorOptions]),
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'JUKELAB on GitHub',
          click: () => void shell.openExternal(REPO_URL),
        },
        {
          label: 'Play in Browser',
          click: () => void shell.openExternal(PLAY_URL),
        },
      ],
    },
  ];
  return Menu.buildFromTemplate(template);
}

function guardNavigation(win: BrowserWindow): void {
  const { webContents } = win;
  webContents.on('will-navigate', (event, url) => {
    let protocol = '';
    try {
      protocol = new URL(url).protocol;
    } catch {
      event.preventDefault();
      return;
    }
    if (protocol === 'file:') return;
    event.preventDefault();
    if (protocol === 'http:' || protocol === 'https:') {
      void shell.openExternal(url);
    }
  });
  webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  webContents.on('will-attach-webview', (event) => event.preventDefault());
}

function runSmoke(win: BrowserWindow): void {
  const pngPath = path.resolve(process.env.JUKELAB_SMOKE_PNG ?? 'smoke.png');
  let settled = false;
  const fail = (err: unknown): void => {
    if (settled) return;
    settled = true;
    console.error('SMOKE FAILED:', err);
    app.exit(1);
  };
  const deadline = setTimeout(() => fail(new Error('timed out waiting for load')), 60_000);
  win.webContents.once('did-finish-load', () => {
    clearTimeout(deadline);
    // Let Phaser boot and Data Dragon requests settle so the shot
    // shows the menu, not the loading label.
    setTimeout(() => {
      void (async () => {
        try {
          const image = await win.webContents.capturePage();
          await writeFile(pngPath, image.toPNG());
          if (settled) return;
          settled = true;
          console.log(`SMOKE OK: wrote ${pngPath}`);
          app.exit(0);
        } catch (err) {
          fail(err);
        }
      })();
    }, 4000);
  });
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    useContentSize: true,
    resizable: true,
    backgroundColor: '#0a1428',
    show: false,
    autoHideMenuBar: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  mainWindow = win;
  guardNavigation(win);
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    mainWindow = null;
  });
  if (SMOKE) runSmoke(win);
  void win.loadFile(indexHtmlPath());
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  void app.whenReady().then(() => {
    // Test-only: simulate a first launch with no network route to
    // Data Dragon. Never active outside the smoke harness.
    if (SMOKE_OFFLINE) {
      session.defaultSession.webRequest.onBeforeRequest(
        { urls: ['*://ddragon.leagueoflegends.com/*'] },
        (_details, callback) => callback({ cancel: true }),
      );
    }
    Menu.setApplicationMenu(buildMenu());
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
