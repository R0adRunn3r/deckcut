import { app, BrowserWindow, ipcMain, nativeTheme, dialog, Menu, MenuItemConstructorOptions, net } from 'electron';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import fs from 'fs';
import pkg from 'electron-updater';
const { autoUpdater } = pkg;

function getSettingsPath() {
    return path.join(app.getPath('userData'), 'electron-settings.json');
}

function loadElectronSettings(): { autoUpdateEnabled?: boolean, updateChannel?: string } {
    try {
        const settingsPath = getSettingsPath();
        if (fs.existsSync(settingsPath)) {
            return JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
        }
    } catch (e) {
        console.error('[Electron] Failed to load settings:', e);
    }
    return {};
}

function saveElectronSettings(settings: { autoUpdateEnabled?: boolean, updateChannel?: string }) {
    try {
        const settingsPath = getSettingsPath();
        const existing = loadElectronSettings();
        fs.writeFileSync(settingsPath, JSON.stringify({ ...existing, ...settings }, null, 2));
    } catch (e) {
        console.error('[Electron] Failed to save settings:', e);
    }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// A packaged app has no console: crashes are written to crash.log in userData
process.on('uncaughtException', (error) => {
    const logPath = path.join(app.getPath('userData'), 'crash.log');
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] Uncaught Exception: ${error.stack || error}\n`);
    console.error('Uncaught Exception:', error);
    dialog.showErrorBox('Uncaught Exception', error.stack || error.toString());
});

process.on('unhandledRejection', (reason) => {
    const logPath = path.join(app.getPath('userData'), 'crash.log');
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] Unhandled Rejection: ${reason}\n`);
    console.error('Unhandled Rejection:', reason);
});

let mainWindow: BrowserWindow | null = null;
let serverPort = 3001; // Replaced by the actual port once the server starts

autoUpdater.logger = console;

/** 'latest': every release. 'stable': only major releases and those promoted to stable. */
function configureUpdateChannel() {
    const settings = loadElectronSettings();

    if (settings.updateChannel === 'stable' || settings.updateChannel === 'latest') {
        autoUpdater.channel = settings.updateChannel;
        console.log(`[Electron] Update channel: ${settings.updateChannel} (user preference)`);
        return;
    }

    autoUpdater.channel = 'latest';
    console.log('[Electron] Update channel: latest (default)');
}

function createWindow() {
    const isDev = !app.isPackaged;

    const iconPath = isDev
        ? path.join(__dirname, '../../client/public/pwa-512x512.png')
        : path.join(process.resourcesPath, 'app.asar', 'client', 'dist', 'pwa-512x512.png');

    mainWindow = new BrowserWindow({
        width: 1400,
        height: 900,
        icon: iconPath,
        webPreferences: {
            preload: path.join(__dirname, 'preload.cjs'),
            nodeIntegration: false,
            contextIsolation: true,
        },
    });

    nativeTheme.themeSource = 'system';

    if (isDev) {
        const url = `http://localhost:5173?serverPort=${serverPort}`;
        mainWindow.loadURL(url);
    } else {
        // __dirname is electron/dist inside app.asar
        const indexPath = path.join(__dirname, '../../client/dist/index.html');
        console.log('[Electron] Loading index from:', indexPath);
        mainWindow.loadFile(indexPath, {
            query: { serverPort: serverPort.toString() }
        });
    }

    if (isDev) {
        mainWindow.webContents.openDevTools();
    }

    const template: MenuItemConstructorOptions[] = [
        {
            label: 'File',
            submenu: [
                { role: 'quit' }
            ]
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
                { role: 'delete' },
                { role: 'selectAll' }
            ]
        },
        {
            label: 'View',
            submenu: [
                { role: 'reload' },
                { role: 'forceReload' },
                { role: 'toggleDevTools' },
                { type: 'separator' },
                { role: 'resetZoom' },
                { role: 'zoomIn' },
                { role: 'zoomOut' },
                { type: 'separator' },
                { role: 'togglefullscreen' }
            ]
        },
        {
            label: 'Help',
            submenu: [
                {
                    label: 'About Deckcut',
                    click: () => {
                        mainWindow?.webContents.send('show-about');
                    }
                },
                { type: 'separator' },
                {
                    label: 'Check for Updates',
                    click: () => {
                        autoUpdater.checkForUpdatesAndNotify();
                    }
                }
            ]
        }
    ];
    const menu = Menu.buildFromTemplate(template);
    Menu.setApplicationMenu(menu);

    if (app.isPackaged) {
        configureUpdateChannel();
        const settings = loadElectronSettings();
        if (settings.autoUpdateEnabled !== false) { // Enabled by default
            autoUpdater.checkForUpdatesAndNotify();
        } else {
            console.log('[Electron] Auto-update check disabled by user');
        }
    }

    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}

ipcMain.handle('check-for-updates', () => {
    if (app.isPackaged) {
        return autoUpdater.checkForUpdatesAndNotify();
    }
    return null;
});

ipcMain.handle('download-update', () => {
    return autoUpdater.downloadUpdate();
});

ipcMain.handle('install-update', () => {
    return autoUpdater.quitAndInstall();
});

autoUpdater.on('checking-for-update', () => {
    mainWindow?.webContents.send('update-status', 'checking');
});

autoUpdater.on('update-available', (info: unknown) => {
    mainWindow?.webContents.send('update-status', 'available', info);
});

autoUpdater.on('update-not-available', (info: unknown) => {
    mainWindow?.webContents.send('update-status', 'not-available', info);
});

autoUpdater.on('error', (err: Error) => {
    mainWindow?.webContents.send('update-status', 'error', err.toString());
});

autoUpdater.on('download-progress', (progressObj: unknown) => {
    mainWindow?.webContents.send('update-status', 'downloading', progressObj);
});

autoUpdater.on('update-downloaded', (info: unknown) => {
    mainWindow?.webContents.send('update-status', 'downloaded', info);
});

app.whenReady().then(async () => {
    // The Express server runs inside Electron's process, so users need no Node.js
    const isDev = !app.isPackaged;

    let serverDir: string;
    let serverScript: string;
    if (isDev) {
        serverDir = path.join(__dirname, '../../server');
        serverScript = path.join(serverDir, 'dist/server/src/index.js');
    } else {
        // Packaged through electron-builder's extraResources, outside app.asar
        serverDir = path.join(process.resourcesPath, 'server');
        serverScript = path.join(serverDir, 'dist/server/src/index.js');
    }

    console.log('[Electron] Server dir:', serverDir);
    console.log('[Electron] Server script:', serverScript);
    console.log('[Electron] Script exists:', fs.existsSync(serverScript));

    try {
        const serverModule = await import(pathToFileURL(serverScript).href);
        console.log('[Electron] Server Module Keys:', Object.keys(serverModule));
        const startServer = serverModule.startServer;

        if (startServer) {
            serverPort = await startServer(0);
            console.log('[Electron] Server started on port:', serverPort);
        } else {
            console.error('[Electron] startServer function not found in server module');
        }
    } catch (err: unknown) {
        console.error('[Electron] Failed to start server:', err);
        const errorMessage = err instanceof Error ? `${err.message}\n${err.stack}` : String(err);
        dialog.showErrorBox('Server Error', `Failed to start server:\n${errorMessage}`);
    }

    ipcMain.handle('get-server-url', () => `http://localhost:${serverPort}`);
    ipcMain.handle('get-app-version', () => app.getVersion());
    ipcMain.handle('get-update-channel', () => autoUpdater.channel || 'latest');
    ipcMain.handle('set-update-channel', (_event, channel: string) => {
        if (channel === 'stable' || channel === 'latest') {
            autoUpdater.channel = channel;
            saveElectronSettings({ updateChannel: channel });
            console.log(`[Electron] Update channel changed to: ${channel}`);
            return true;
        }
        return false;
    });
    ipcMain.handle('get-auto-update-enabled', () => {
        const settings = loadElectronSettings();
        return settings.autoUpdateEnabled !== false;
    });
    ipcMain.handle('set-auto-update-enabled', (_event, enabled: boolean) => {
        saveElectronSettings({ autoUpdateEnabled: enabled });
        console.log(`[Electron] Auto-update enabled: ${enabled}`);
        return true;
    });

    ipcMain.handle('fetch-moxfield-deck', async (_event, deckId: string) => {
        const MOXFIELD_API = 'https://api2.moxfield.com/v2';
        const url = `${MOXFIELD_API}/decks/all/${deckId}`;

        console.log(`[Electron/Moxfield] Fetching deck: ${deckId}`);
        console.log(`[Electron/Moxfield] URL: ${url}`);

        try {
            // net.fetch uses Chromium's network stack, whose TLS fingerprint Moxfield's Cloudflare protection accepts
            console.log('[Electron/Moxfield] Using net.fetch (Chromium network stack)');

            const response = await net.fetch(url, {
                headers: {
                    'Accept': 'application/json',
                    'Accept-Language': 'en-US,en;q=0.9',
                },
            });

            console.log(`[Electron/Moxfield] Response status: ${response.status}`);
            console.log(`[Electron/Moxfield] Response headers:`, Object.fromEntries(response.headers.entries()));

            if (!response.ok) {
                const errorText = await response.text();
                console.error(`[Electron/Moxfield] Error response body: ${errorText.substring(0, 500)}`);

                if (response.status === 404) {
                    throw new Error('Deck not found. It may be private or deleted.');
                }
                if (response.status === 403) {
                    console.error('[Electron/Moxfield] Got 403 - Cloudflare may still be blocking');
                    throw new Error('Access denied by Cloudflare. Please try again later.');
                }
                throw new Error(`Moxfield API error: ${response.status} ${response.statusText}`);
            }

            const data = await response.json();
            console.log(`[Electron/Moxfield] Successfully fetched deck: ${data.name || deckId}`);
            console.log(`[Electron/Moxfield] Card counts - Mainboard: ${data.mainboardCount}, Sideboard: ${data.sideboardCount}`);

            return data;
        } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            console.error(`[Electron/Moxfield] Fetch failed: ${errorMessage}`);
            if (error instanceof Error && error.stack) {
                console.error(`[Electron/Moxfield] Stack: ${error.stack}`);
            }
            throw error;
        }
    });
    createWindow();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});
