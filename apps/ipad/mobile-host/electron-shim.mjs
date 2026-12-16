// A stand-in for the `electron` module, so PI-Desktop's main process can run
// in plain Node (nodejs-mobile on iPad). The APIs the headless host really
// needs are implemented; everything else is a "deep stub": any property read
// or call returns another stub, so desktop-only code paths (menus, tray,
// windows, shortcuts) run without effect instead of crashing. Every stubbed
// path is recorded so we can see which desktop features the host touched.
import { EventEmitter } from "node:events";
import { mkdirSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const realFetch = globalThis.fetch.bind(globalThis);
export const stubbedPaths = new Map();

export function stub(path) {
  const target = function () {};
  return new Proxy(target, {
    get(_t, key) {
      if (key === "then") return undefined; // never look like a promise
      if (key === Symbol.toPrimitive) return () => "";
      if (key === Symbol.iterator) return function* () {};
      if (typeof key === "symbol") return undefined;
      const next = `${path}.${key}`;
      stubbedPaths.set(next, (stubbedPaths.get(next) ?? 0) + 1);
      return stub(next);
    },
    apply() {
      return stub(`${path}()`);
    },
    construct() {
      return stub(`new ${path}`);
    },
    set() {
      return true;
    },
  });
}

/** Wrap a partial implementation so missing members fall back to stubs. */
export function partial(name, impl) {
  return new Proxy(impl, {
    get(t, key, receiver) {
      if (key in t) return Reflect.get(t, key, receiver);
      if (key === "then") return undefined;
      if (typeof key === "symbol") return undefined;
      const next = `${name}.${key}`;
      stubbedPaths.set(next, (stubbedPaths.get(next) ?? 0) + 1);
      return stub(next);
    },
  });
}

const config = {
  dataDir: process.env.PI_DESKTOP_DATA_DIR ?? join(homedir(), ".pi-desktop"),
  version: process.env.PI_MOBILE_APP_VERSION ?? "0.25.0-beta.4",
  locale: process.env.PI_MOBILE_LOCALE ?? "zh-CN",
};

function userDataPath(name) {
  const dir = join(config.dataDir, "electron", name);
  mkdirSync(dir, { recursive: true });
  return dir;
}

// ---- app -------------------------------------------------------------------
const appEmitter = new EventEmitter();
appEmitter.setMaxListeners(0);
let readyResolve;
const ready = new Promise((resolve) => (readyResolve = resolve));
let isReady = false;
setTimeout(() => {
  isReady = true;
  readyResolve();
  appEmitter.emit("ready", {}, {});
}, 0);

export const app = partial("app", {
  isPackaged: false,
  name: "PI-Desktop",
  commandLine: partial("app.commandLine", { appendSwitch() {}, hasSwitch: () => false, getSwitchValue: () => "" }),
  on: (...a) => (appEmitter.on(...a), app),
  once: (...a) => (appEmitter.once(...a), app),
  off: (...a) => (appEmitter.off(...a), app),
  removeListener: (...a) => (appEmitter.removeListener(...a), app),
  emit: (...a) => appEmitter.emit(...a),
  whenReady: () => ready,
  isReady: () => isReady,
  getName: () => "PI-Desktop",
  setName() {},
  getVersion: () => config.version,
  getLocale: () => config.locale,
  getPreferredSystemLanguages: () => [config.locale],
  getSystemLocale: () => config.locale,
  getAppPath: () => process.cwd(),
  getPath(name) {
    switch (name) {
      case "home": return homedir();
      case "temp": return tmpdir();
      case "exe": return process.execPath;
      case "userData":
      case "appData":
      case "sessionData": return userDataPath("userData");
      case "logs": return userDataPath("logs");
      case "crashDumps": return userDataPath("crashDumps");
      default: return userDataPath(name);
    }
  },
  setPath() {},
  requestSingleInstanceLock: () => true,
  hasSingleInstanceLock: () => true,
  releaseSingleInstanceLock() {},
  setAppUserModelId() {},
  setAsDefaultProtocolClient: () => false,
  isDefaultProtocolClient: () => false,
  setLoginItemSettings() {},
  getLoginItemSettings: () => ({ openAtLogin: false }),
  getGPUFeatureStatus: () => ({}),
  disableHardwareAcceleration() {},
  setAboutPanelOptions() {},
  focus() {},
  hide() {},
  show() {},
  quit() { appEmitter.emit("before-quit", { preventDefault() {} }); },
  exit() {},
  relaunch() {},
  isInApplicationsFolder: () => false,
  dock: stub("app.dock"),
});

// ---- ipcMain -----------------------------------------------------------------
const ipcHandlers = new Map();
const ipcEmitter = new EventEmitter();
export const ipcMain = partial("ipcMain", {
  handle: (channel, handler) => ipcHandlers.set(channel, handler),
  handleOnce: (channel, handler) => ipcHandlers.set(channel, handler),
  removeHandler: (channel) => ipcHandlers.delete(channel),
  on: (...a) => (ipcEmitter.on(...a), ipcMain),
  once: (...a) => (ipcEmitter.once(...a), ipcMain),
  off: (...a) => (ipcEmitter.off(...a), ipcMain),
  removeListener: (...a) => (ipcEmitter.removeListener(...a), ipcMain),
  removeAllListeners: (...a) => (ipcEmitter.removeAllListeners(...a), ipcMain),
});
export const __mobile = { ipcHandlers, ipcEmitter, config };

// ---- windows -----------------------------------------------------------------
let nextWindowId = 1;
const windows = new Set();

function fakeWebContents(id) {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(0);
  // One page per webContents: the URL main loaded, and a top frame that stays
  // the same object, because main's sender checks compare frames by identity
  // and the frame's URL against getURL().
  const page = { url: "about:blank" };
  const mainFrame = partial(`webContents#${id}.mainFrame`, {
    get url() { return page.url; },
    get top() { return mainFrame; },
    parent: null,
    frameTreeNodeId: id,
    routingId: id,
    processId: 0,
    send() {},
  });
  const contents = partial(`webContents#${id}`, {
    id,
    mainFrame,
    on: (...a) => (emitter.on(...a), undefined),
    once: (...a) => (emitter.once(...a), undefined),
    off: (...a) => (emitter.off(...a), undefined),
    removeListener: (...a) => (emitter.removeListener(...a), undefined),
    send() {},
    isDestroyed: () => false,
    isLoading: () => false,
    isCrashed: () => false,
    isFocused: () => true,
    getURL: () => page.url,
    loadURL: async (url) => { page.url = String(url); },
    loadFile: async (file) => { page.url = pathToFileURL(resolve(String(file))).href; },
    executeJavaScript: async () => undefined,
    setWindowOpenHandler() {},
    getZoomFactor: () => 1,
    setZoomFactor() {},
    session: stub("webContents.session"),
  });
  return contents;
}

export class BrowserWindow extends EventEmitter {
  static getAllWindows() { return [...windows]; }
  static getFocusedWindow() { return [...windows][0] ?? null; }
  static fromWebContents(wc) { return [...windows].find((w) => w.webContents === wc) ?? null; }
  static fromId(id) { return [...windows].find((w) => w.id === id) ?? null; }
  constructor(options = {}) {
    super();
    this.setMaxListeners(0);
    this.id = nextWindowId++;
    this.webContents = fakeWebContents(this.id);
    this.contentView = stub("BrowserWindow.contentView");
    this._bounds = { x: 0, y: 0, width: options.width ?? 1024, height: options.height ?? 768 };
    this._destroyed = false;
    // Register the proxy main holds, so fromWebContents() and
    // getAllWindows() hand back the same object as `new BrowserWindow()`.
    const self = partial(`BrowserWindow#${this.id}`, this);
    windows.add(self);
    return self;
  }
  isDestroyed() { return this._destroyed; }
  destroy() { this._destroyed = true; windows.delete(this); this.emit("closed"); }
  close() { this.destroy(); }
  isVisible() { return true; }
  isMinimized() { return false; }
  isMaximized() { return false; }
  isFullScreen() { return false; }
  isFocused() { return true; }
  isAlwaysOnTop() { return false; }
  getBounds() { return { ...this._bounds }; }
  getContentBounds() { return { ...this._bounds }; }
  getSize() { return [this._bounds.width, this._bounds.height]; }
  getContentSize() { return [this._bounds.width, this._bounds.height]; }
  getPosition() { return [this._bounds.x, this._bounds.y]; }
  getTitle() { return "PI-Desktop"; }
  loadURL(url) { return this.webContents.loadURL(url); }
  loadFile(file) { return this.webContents.loadFile(file); }
}

export class WebContentsView {
  constructor() {
    this.webContents = fakeWebContents(nextWindowId++);
    return partial("WebContentsView", this);
  }
}

export class View {
  constructor() { return partial("View", this); }
}

export class Notification extends EventEmitter {
  static isSupported() { return false; }
  show() {}
  close() {}
}

export class Tray extends EventEmitter {
  constructor() { super(); return partial("Tray", this); }
}

export class MessageChannelMain {
  constructor() {
    const { MessageChannel } = globalThis;
    const channel = new MessageChannel();
    this.port1 = channel.port1;
    this.port2 = channel.port2;
  }
}

// ---- other modules -------------------------------------------------------------
export const net = partial("net", {
  fetch: (input, init) => realFetch(input, init),
  isOnline: () => true,
  online: true,
});

export const safeStorage = partial("safeStorage", {
  isEncryptionAvailable: () => false,
  getSelectedStorageBackend: () => "basic_text",
});

export const nativeTheme = partial("nativeTheme", Object.assign(new EventEmitter(), {
  shouldUseDarkColors: false,
  shouldUseHighContrastColors: false,
  themeSource: "system",
}));

const powerEmitter = new EventEmitter();
export const powerMonitor = partial("powerMonitor", {
  on: (...a) => (powerEmitter.on(...a), powerMonitor),
  once: (...a) => (powerEmitter.once(...a), powerMonitor),
  off: (...a) => (powerEmitter.off(...a), powerMonitor),
  removeListener: (...a) => (powerEmitter.removeListener(...a), powerMonitor),
  getSystemIdleTime: () => 0,
  isOnBatteryPower: () => false,
});

export const screen = partial("screen", Object.assign(new EventEmitter(), {
  getPrimaryDisplay: () => ({ id: 1, bounds: { x: 0, y: 0, width: 1366, height: 1024 }, workArea: { x: 0, y: 0, width: 1366, height: 1024 }, scaleFactor: 2, size: { width: 1366, height: 1024 } }),
  getAllDisplays: () => [screen.getPrimaryDisplay()],
  getDisplayMatching: () => screen.getPrimaryDisplay(),
  getDisplayNearestPoint: () => screen.getPrimaryDisplay(),
  getCursorScreenPoint: () => ({ x: 0, y: 0 }),
}));

export const systemPreferences = partial("systemPreferences", Object.assign(new EventEmitter(), {
  getMediaAccessStatus: () => "not-determined",
  askForMediaAccess: async () => false,
  isTrustedAccessibilityClient: () => false,
  getUserDefault: () => undefined,
  getAccentColor: () => "0a84ffff",
}));

export const globalShortcut = partial("globalShortcut", {
  register: () => false,
  isRegistered: () => false,
  unregister() {},
  unregisterAll() {},
});

export const powerSaveBlocker = partial("powerSaveBlocker", {
  start: () => 0,
  stop() {},
  isStarted: () => false,
});

export const protocol = partial("protocol", {
  registerSchemesAsPrivileged() {},
  handle() {},
  unhandle() {},
  isProtocolHandled: () => false,
});

export const crashReporter = partial("crashReporter", { start() {}, addExtraParameter() {} });

export const clipboard = partial("clipboard", {
  readText: () => "",
  writeText() {},
  readImage: () => nativeImage.createEmpty(),
  availableFormats: () => [],
  has: () => false,
  read: () => "",
});

export const nativeImage = partial("nativeImage", {
  createEmpty: () => partial("NativeImage", { isEmpty: () => true, toPNG: () => Buffer.alloc(0), toDataURL: () => "", getSize: () => ({ width: 0, height: 0 }), resize() { return this; } }),
  createFromPath: () => nativeImage.createEmpty(),
  createFromBuffer: () => nativeImage.createEmpty(),
  createFromDataURL: () => nativeImage.createEmpty(),
});

export const Menu = partial("Menu", {
  buildFromTemplate: () => stub("Menu.instance"),
  setApplicationMenu() {},
  getApplicationMenu: () => null,
});

export const dialog = partial("dialog", {
  showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
  showSaveDialog: async () => ({ canceled: true, filePath: undefined }),
  showMessageBox: async () => ({ response: 0, checkboxChecked: false }),
  showErrorBox() {},
});

export const shell = partial("shell", {
  openExternal: async () => {},
  openPath: async () => "unsupported on iPad",
  showItemInFolder() {},
  trashItem: async () => {},
  beep() {},
});

// Electron adds these to `process`; desktop code reads them.
if (typeof process.getSystemVersion !== "function") {
  process.getSystemVersion = () => process.env.PI_MOBILE_OS_VERSION ?? "17.0.0";
}
if (process.versions.electron === undefined) {
  Object.defineProperty(process.versions, "electron", { value: "0.0.0-mobile", enumerable: true });
}

function fakeSession(name) {
  return partial(name, {
    // No system proxy on iPad: every request goes direct.
    resolveProxy: async () => "DIRECT",
    setProxy: async () => {},
    closeAllConnections: async () => {},
    clearCache: async () => {},
    clearStorageData: async () => {},
    setPermissionRequestHandler() {},
    setPermissionCheckHandler() {},
    setDevicePermissionHandler() {},
    setDisplayMediaRequestHandler() {},
    getUserAgent: () => "PI-Desktop-iPad",
    setUserAgent() {},
    on() {},
    once() {},
    webRequest: stub(`${name}.webRequest`),
    protocol,
    cookies: stub(`${name}.cookies`),
    fetch: (input, init) => realFetch(input, init),
  });
}
const defaultSession = fakeSession("session.defaultSession");
export const session = partial("session", {
  defaultSession,
  fromPartition: () => defaultSession,
  fromPath: () => defaultSession,
});
export const desktopCapturer = partial("desktopCapturer", { getSources: async () => [] });
export const utilityProcess = stub("utilityProcess");
export const contextBridge = stub("contextBridge");
export const ipcRenderer = stub("ipcRenderer");
export const autoUpdater = stub("autoUpdater");

export default {
  app, ipcMain, BrowserWindow, WebContentsView, View, Notification, Tray, MessageChannelMain,
  net, safeStorage, nativeTheme, powerMonitor, screen, systemPreferences, globalShortcut,
  powerSaveBlocker, protocol, crashReporter, clipboard, nativeImage, Menu, dialog, shell,
  session, desktopCapturer, utilityProcess, contextBridge, ipcRenderer, autoUpdater,
};
