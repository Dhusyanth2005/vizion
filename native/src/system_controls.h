#pragma once
#include <napi.h>

Napi::Value GetVolume(const Napi::CallbackInfo& info);
Napi::Value SetVolume(const Napi::CallbackInfo& info);
Napi::Value GetBrightness(const Napi::CallbackInfo& info);
Napi::Value SetBrightness(const Napi::CallbackInfo& info);
Napi::Value GetBattery(const Napi::CallbackInfo& info);
Napi::Value GetWifiStatus(const Napi::CallbackInfo& info);
Napi::Value SetWifiEnabled(const Napi::CallbackInfo& info);
Napi::Value GetBluetoothStatus(const Napi::CallbackInfo& info);
Napi::Value SetBluetoothEnabled(const Napi::CallbackInfo& info);
