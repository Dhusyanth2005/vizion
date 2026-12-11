#define WIN32_LEAN_AND_MEAN
#define UNICODE
#define _UNICODE
#include <windows.h>
#include <atomic>
#include <thread>
#include <string>
#include <napi.h>
#include "window_hook.h"
#include "taskbar_manager.h"

static std::atomic<bool> g_hookRunning{false};
static std::thread g_hookThread;
static DWORD g_hookThreadId = 0;
static Napi::ThreadSafeFunction g_tsfn;
static std::atomic<bool> g_hasTsfn{false};

struct WinEventPayload {
    std::string kind; // "foreground" | "windows"
};

static VOID CALLBACK WinEventProc(
    HWINEVENTHOOK /*hWinEventHook*/,
    DWORD event,
    HWND /*hwnd*/,
    LONG idObject,
    LONG /*idChild*/,
    DWORD /*idEventThread*/,
    DWORD /*dwmsEventTime*/
) {
    if (!g_hookRunning.load() || !g_hasTsfn.load()) return;

    if (event == EVENT_SYSTEM_FOREGROUND ||
        event == EVENT_SYSTEM_MINIMIZESTART ||
        event == EVENT_SYSTEM_MINIMIZEEND) {
        EnforceTaskbarGuardIfHidden();
        auto* payload = new WinEventPayload{ "foreground" };
        if (g_tsfn.NonBlockingCall(payload, [](Napi::Env env, Napi::Function jsCb, WinEventPayload* data) {
            jsCb.Call({ Napi::String::New(env, data->kind) });
            delete data;
        }) != napi_ok) {
            delete payload;
        }
        return;
    }

    if (idObject == OBJID_WINDOW) {
        static ULONGLONG lastEmit = 0;
        ULONGLONG now = GetTickCount64();
        if (now - lastEmit < 160) return;
        lastEmit = now;

        EnforceTaskbarGuardIfHidden();
        auto* payload = new WinEventPayload{ "windows" };
        if (g_tsfn.NonBlockingCall(payload, [](Napi::Env env, Napi::Function jsCb, WinEventPayload* data) {
            jsCb.Call({ Napi::String::New(env, data->kind) });
            delete data;
        }) != napi_ok) {
            delete payload;
        }
        if (event == EVENT_OBJECT_HIDE || event == EVENT_OBJECT_DESTROY) {
            auto* fgPayload = new WinEventPayload{ "foreground" };
            if (g_tsfn.NonBlockingCall(fgPayload, [](Napi::Env env, Napi::Function jsCb, WinEventPayload* data) {
                jsCb.Call({ Napi::String::New(env, data->kind) });
                delete data;
            }) != napi_ok) {
                delete fgPayload;
            }
        }
    }
}

static void HookThreadMain() {
    g_hookThreadId = GetCurrentThreadId();
    MSG msg;
    PeekMessageW(&msg, nullptr, WM_USER, WM_USER, PM_NOREMOVE);

    DWORD flags = WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS;
    HWINEVENTHOOK hFg = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, nullptr, WinEventProc, 0, 0, WINEVENT_OUTOFCONTEXT);
    HWINEVENTHOOK hMin = SetWinEventHook(EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZEEND, nullptr, WinEventProc, 0, 0, WINEVENT_OUTOFCONTEXT);
    HWINEVENTHOOK hObj = SetWinEventHook(EVENT_OBJECT_CREATE, EVENT_OBJECT_NAMECHANGE, nullptr, WinEventProc, 0, 0, flags);

    HWND lastTimerFg = nullptr;
    BOOL lastTimerIconic = FALSE;
    SetTimer(nullptr, 1, 400, nullptr);

    while (g_hookRunning.load() && GetMessageW(&msg, nullptr, 0, 0) > 0) {
        if (msg.message == WM_TIMER) {
            EnforceTaskbarGuardIfHidden();
            HWND curFg = GetForegroundWindow();
            BOOL curIconic = curFg ? IsIconic(curFg) : FALSE;
            if (curFg != lastTimerFg || curIconic != lastTimerIconic) {
                lastTimerFg = curFg;
                lastTimerIconic = curIconic;
                if (g_hookRunning.load() && g_hasTsfn.load()) {
                    auto* payload = new WinEventPayload{ "foreground" };
                    if (g_tsfn.NonBlockingCall(payload, [](Napi::Env env, Napi::Function jsCb, WinEventPayload* data) {
                        jsCb.Call({ Napi::String::New(env, data->kind) });
                        delete data;
                    }) != napi_ok) {
                        delete payload;
                    }
                }
            }
        }
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }

    if (hFg) UnhookWinEvent(hFg);
    if (hMin) UnhookWinEvent(hMin);
    if (hObj) UnhookWinEvent(hObj);
    g_hookThreadId = 0;
}

Napi::Value StartWindowHook(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsFunction()) {
        return Napi::Boolean::New(env, false);
    }

    if (g_hookRunning.load()) {
        return Napi::Boolean::New(env, true);
    }

    g_tsfn = Napi::ThreadSafeFunction::New(
        env,
        info[0].As<Napi::Function>(),
        "VizionDeckWindowHook",
        0,
        1
    );
    g_tsfn.Unref(env);
    g_hasTsfn.store(true);
    g_hookRunning.store(true);
    g_hookThread = std::thread(HookThreadMain);
    return Napi::Boolean::New(env, true);
}

Napi::Value StopWindowHook(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (!g_hookRunning.exchange(false)) return env.Undefined();

    if (g_hookThreadId != 0) {
        PostThreadMessageW(g_hookThreadId, WM_QUIT, 0, 0);
    }
    if (g_hookThread.joinable()) {
        g_hookThread.join();
    }
    if (g_hasTsfn.exchange(false)) {
        g_tsfn.Release();
    }
    return env.Undefined();
}
