// Stand-in for `electron-updater`: the iPad app updates through the App
// Store / TestFlight, never by downloading itself.
import { EventEmitter } from "node:events";
import { partial } from "./electron-shim.mjs";

const autoUpdater = partial(
  "autoUpdater",
  Object.assign(new EventEmitter(), {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    allowPrerelease: false,
    checkForUpdates: async () => null,
    checkForUpdatesAndNotify: async () => null,
    downloadUpdate: async () => [],
    quitAndInstall() {},
    setFeedURL() {},
  }),
);

class NsisUpdater extends EventEmitter {}

export { autoUpdater, NsisUpdater };
export default { autoUpdater, NsisUpdater };
