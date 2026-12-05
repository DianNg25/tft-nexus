const path = require('node:path');
const { app, BrowserWindow, session, shell } = require('electron');

function createWindow() {
  const window = new BrowserWindow({
    title: 'TFT Nexus',
    width: 1240,
    height: 900,
    minWidth: 360,
    minHeight: 550,
    backgroundColor: '#101019',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url === 'https://github.com/clutch-ai1/claudeTFTmeloo') {
      shell.openExternal(url).catch(console.error);
    }
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  return window.loadFile(path.join(__dirname, 'index.html'));
}

function openApp() {
  createWindow().catch((error) => {
    console.error(error);
    app.quit();
  });
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  openApp();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) openApp();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
