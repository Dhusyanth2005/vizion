#pragma once
#include <napi.h>

Napi::Value HideWindowsTaskbar(const Napi::CallbackInfo& info);
Napi::Value ShowWindowsTaskbar(const Napi::CallbackInfo& info);
Napi::Value GetRunningApps(const Napi::CallbackInfo& info);
Napi::Value GetAppIcon(const Napi::CallbackInfo& info);
Napi::Value FocusWindow(const Napi::CallbackInfo& info);
Napi::Value GetForegroundInfo(const Napi::CallbackInfo& info);

// Internal helper for window_hook / exit safety
void EnforceTaskbarGuardIfHidden();
void RestoreTaskbarNative();
