#include <napi.h>
#include "taskbar_manager.h"
#include "media_session.h"
#include "system_controls.h"
#include "window_hook.h"

Napi::Object Init(Napi::Env env, Napi::Object exports) {
    // Taskbar & window management
    exports.Set("hideWindowsTaskbar", Napi::Function::New(env, HideWindowsTaskbar));
    exports.Set("showWindowsTaskbar", Napi::Function::New(env, ShowWindowsTaskbar));
    exports.Set("getRunningApps", Napi::Function::New(env, GetRunningApps));
    exports.Set("getAppIcon", Napi::Function::New(env, GetAppIcon));
    exports.Set("focusWindow", Napi::Function::New(env, FocusWindow));
    exports.Set("getForegroundInfo", Napi::Function::New(env, GetForegroundInfo));
    exports.Set("startWindowHook", Napi::Function::New(env, StartWindowHook));
    exports.Set("stopWindowHook", Napi::Function::New(env, StopWindowHook));

    // Media session & audio endpoint watcher
    exports.Set("getCurrentMedia", Napi::Function::New(env, GetCurrentMedia));
    exports.Set("mediaPlay", Napi::Function::New(env, MediaPlay));
    exports.Set("mediaPause", Napi::Function::New(env, MediaPause));
    exports.Set("mediaNext", Napi::Function::New(env, MediaNext));
    exports.Set("mediaPrev", Napi::Function::New(env, MediaPrev));
    exports.Set("startAudioEndpointWatcher", Napi::Function::New(env, StartAudioEndpointWatcher));
    exports.Set("stopAudioEndpointWatcher", Napi::Function::New(env, StopAudioEndpointWatcher));
    exports.Set("getNotifications", Napi::Function::New(env, GetNotifications));

    // System controls & Core Audio
    exports.Set("getVolume", Napi::Function::New(env, GetVolume));
    exports.Set("setVolume", Napi::Function::New(env, SetVolume));
    exports.Set("getMuted", Napi::Function::New(env, GetMuted));
    exports.Set("setMuted", Napi::Function::New(env, SetMuted));
    exports.Set("getAudioPeak", Napi::Function::New(env, GetAudioPeak));
    exports.Set("getDefaultAudioDeviceId", Napi::Function::New(env, GetDefaultAudioDeviceId));
    exports.Set("isProcessAudioPlaying", Napi::Function::New(env, IsProcessAudioPlaying));
    exports.Set("getBrightness", Napi::Function::New(env, GetBrightness));
    exports.Set("setBrightness", Napi::Function::New(env, SetBrightness));
    exports.Set("getBattery", Napi::Function::New(env, GetBattery));
    exports.Set("getWifiStatus", Napi::Function::New(env, GetWifiStatus));
    exports.Set("setWifiEnabled", Napi::Function::New(env, SetWifiEnabled));
    exports.Set("getBluetoothStatus", Napi::Function::New(env, GetBluetoothStatus));
    exports.Set("setBluetoothEnabled", Napi::Function::New(env, SetBluetoothEnabled));
    exports.Set("getNightLight", Napi::Function::New(env, GetNightLight));
    exports.Set("setNightLight", Napi::Function::New(env, SetNightLight));

    return exports;
}

NODE_API_MODULE(viziondeck_native, Init)
