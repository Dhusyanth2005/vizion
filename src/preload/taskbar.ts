import { contextBridge, ipcRenderer } from 'electron'
import { configBridge } from './configBridge'

contextBridge.exposeInMainWorld('electronAPI', {
  // Apps
  getApps: () => ipcRenderer.invoke('taskbar:apps'),
  launchApp: (hwnd: number) => ipcRenderer.invoke('taskbar:launch', hwnd),
  launchInstalledApp: (appId: string) => ipcRenderer.invoke('taskbar:launchInstalled', appId),
  getAppIcon: (hwnd: number) => ipcRenderer.invoke('taskbar:icon', hwnd),

  // Pinned apps
  getPinned: () => ipcRenderer.invoke('pinned:get'),
  getPinnedMeta: () => ipcRenderer.invoke('pinned:getMeta'),
  pinApp: (exe: string) => ipcRenderer.invoke('pinned:add', exe),
  unpinApp: (exe: string) => ipcRenderer.invoke('pinned:remove', exe),
  showAppContextMenu: (payload: {
    name: string
    pinKey: string
    hwnd: number
    exe?: string
    icon?: string
    appId?: string
    running: boolean
    isPinned: boolean
  }) => ipcRenderer.send('taskbar:contextMenu', payload),
  onPinnedUpdate: (cb: (data: { keys: string[]; meta: Record<string, any> }) => void) => {
    ipcRenderer.on('taskbar:pinned:update', (_e, data) => cb(data))
  },

  // Config
  ...configBridge,

  // Windows
  reportPillWidth: (width: number) => ipcRenderer.send('taskbar:resize', width),
  openSettings: () => ipcRenderer.invoke('window:openSettings'),
  openRecycleBin: () => ipcRenderer.invoke('system:recycleBin'),
  getRecycleBinIcon: () => ipcRenderer.invoke('system:recycleBinIcon'),
  toggleLaunchpad: () => ipcRenderer.invoke('window:toggleLaunchpad'),
  toggleControls: () => ipcRenderer.invoke('window:toggleControls'),
  openQuickSettings: () => ipcRenderer.invoke('system:openQuickSettings'),
  openNotificationCenter: () => ipcRenderer.invoke('system:openNotificationCenter'),
  getWifiStatus: () => ipcRenderer.invoke('wifi:status'),
  getVolume: () => ipcRenderer.invoke('volume:get'),
  getBattery: () => ipcRenderer.invoke('battery:status'),

  // Push events from main
  onAppsUpdate: (cb: (apps: any[]) => void) => {
    ipcRenderer.on('taskbar:apps:update', (_e, apps) => cb(apps))
  },
  onVisibilityChange: (cb: (visible: boolean) => void) => {
    ipcRenderer.on('taskbar:visibility', (_e, visible) => cb(visible))
  },
  getVisibility: () => ipcRenderer.invoke('taskbar:getVisibility'),
  onCursorOutside: (cb: () => void) => {
    const fn = () => cb()
    ipcRenderer.on('taskbar:cursor-outside', fn)
    return () => ipcRenderer.removeListener('taskbar:cursor-outside', fn)
  },
  getBackdropWallpaper: () => ipcRenderer.invoke('backdrop:get'),
  onBackdropWallpaper: (cb: (data: any) => void) => {
    const fn = (_e: any, data: any) => cb(data)
    ipcRenderer.on('backdrop:wallpaper', fn)
    return () => ipcRenderer.removeListener('backdrop:wallpaper', fn)
  }
})
