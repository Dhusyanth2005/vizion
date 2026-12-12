#include <napi.h>
#include "taskbar_manager.h"
#include "media_session.h"
#include "system_controls.h"
#include "window_hook.h"

Napi::Object Init(Napi::Env env, Napi::Object exports) {
    // Taskbar management
    exports.Set("hideWindowsTaskbar", Napi::Function::New(env, HideWindowsTaskbar));
    exports.Set("showWindowsTaskbar", Napi::Function::New(env, ShowWindowsTaskbar));
    exports.Set("getRunningApps", Napi::Function::New(env, GetRunningApps));
    exports.Set("getAppIcon", Napi::Function::New(env, GetAppIcon));
    exports.Set("focusWindow", Napi::Function::New(env, FocusWindow));

    // Media session
    exports.Set("getCurrentMedia", Napi::Function::New(env, GetCurrentMedia));
    exports.Set("mediaPlay", Napi::Function::New(env, MediaPlay));
    exports.Set("mediaPause", Napi::Function::New(env, MediaPause));
    exports.Set("mediaNext", Napi::Function::New(env, MediaNext));
    exports.Set("mediaPrev", Napi::Function::New(env, MediaPrev));

    // System controls
    exports.Set("getVolume", Napi::Function::New(env, GetVolume));
    exports.Set("setVolume", Napi::Function::New(env, SetVolume));
    exports.Set("getBrightness", Napi::Function::New(env, GetBrightness));
    exports.Set("setBrightness", Napi::Function::New(env, SetBrightness));
    exports.Set("getBattery", Napi::Function::New(env, GetBattery));
    exports.Set("getWifiStatus", Napi::Function::New(env, GetWifiStatus));
    exports.Set("setWifiEnabled", Napi::Function::New(env, SetWifiEnabled));
    exports.Set("getBluetoothStatus", Napi::Function::New(env, GetBluetoothStatus));
    exports.Set("setBluetoothEnabled", Napi::Function::New(env, SetBluetoothEnabled));

    return exports;
}

NODE_API_MODULE(viziondeck_native, Init)
