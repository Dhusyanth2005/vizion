#pragma once
#include <napi.h>

Napi::Value GetCurrentMedia(const Napi::CallbackInfo& info);
Napi::Value MediaPlay(const Napi::CallbackInfo& info);
Napi::Value MediaPause(const Napi::CallbackInfo& info);
Napi::Value MediaNext(const Napi::CallbackInfo& info);
Napi::Value MediaPrev(const Napi::CallbackInfo& info);
Napi::Value StartAudioEndpointWatcher(const Napi::CallbackInfo& info);
Napi::Value StopAudioEndpointWatcher(const Napi::CallbackInfo& info);
Napi::Value GetNotifications(const Napi::CallbackInfo& info);
