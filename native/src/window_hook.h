#pragma once
#include <napi.h>

Napi::Value StartWindowHook(const Napi::CallbackInfo& info);
Napi::Value StopWindowHook(const Napi::CallbackInfo& info);
