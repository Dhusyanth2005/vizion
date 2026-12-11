#define WIN32_LEAN_AND_MEAN
#define UNICODE
#define _UNICODE
#include <windows.h>
#include <shellapi.h>
#include <dwmapi.h>
#include <psapi.h>
#include <atomic>
#include <vector>
#include <string>
#include <cstdlib>
#include <napi.h>
#include "taskbar_manager.h"
#include "utils.h"

#ifndef DWMWA_CLOAKED
#define DWMWA_CLOAKED 14
#endif

static std::atomic<bool> g_taskbarHidden{false};
static std::atomic<bool> g_atexitRegistered{false};

static void SetTrayVisibility(bool show) {
    int cmd = show ? SW_SHOW : SW_HIDE;
    HWND primary = FindWindowW(L"Shell_TrayWnd", nullptr);
    if (primary) {
        ShowWindow(primary, cmd);
    }
    HWND sec = FindWindowExW(nullptr, nullptr, L"Shell_SecondaryTrayWnd", nullptr);
    while (sec) {
        ShowWindow(sec, cmd);
        sec = FindWindowExW(nullptr, sec, L"Shell_SecondaryTrayWnd", nullptr);
    }
}

void RestoreTaskbarNative() {
    if (g_taskbarHidden.exchange(false)) {
        SetTrayVisibility(true);
    }
}

void EnforceTaskbarGuardIfHidden() {
    if (g_taskbarHidden.load()) {
        HWND primary = FindWindowW(L"Shell_TrayWnd", nullptr);
        if (primary && IsWindowVisible(primary)) {
            SetTrayVisibility(false);
        }
    }
}

Napi::Value HideWindowsTaskbar(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (!g_atexitRegistered.exchange(true)) {
        std::atexit(RestoreTaskbarNative);
    }
    g_taskbarHidden.store(true);
    SetTrayVisibility(false);
    return env.Undefined();
}

Napi::Value ShowWindowsTaskbar(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    g_taskbarHidden.store(false);
    SetTrayVisibility(true);
    return env.Undefined();
}

struct AppWindowInfo {
    DWORD pid;
    HWND hwnd;
    std::wstring title;
    std::wstring exePath;
};

static bool IsIgnoredClass(const wchar_t* cls) {
    return wcscmp(cls, L"Progman") == 0 ||
           wcscmp(cls, L"WorkerW") == 0 ||
           wcscmp(cls, L"Shell_TrayWnd") == 0 ||
           wcscmp(cls, L"Shell_SecondaryTrayWnd") == 0 ||
           wcscmp(cls, L"Windows.UI.Core.CoreWindow") == 0;
}

static BOOL CALLBACK EnumWindowsProc(HWND hwnd, LPARAM lParam) {
    if (!IsWindowVisible(hwnd)) return TRUE;
    if (GetWindowTextLengthW(hwnd) == 0) return TRUE;

    wchar_t cls[128] = {};
    GetClassNameW(hwnd, cls, 128);
    if (IsIgnoredClass(cls)) return TRUE;

    bool isExplorer = (wcscmp(cls, L"CabinetWClass") == 0 || wcscmp(cls, L"ExploreWClass") == 0);
    if (!isExplorer) {
        if (GetWindow(hwnd, GW_OWNER) != nullptr) return TRUE;
        LONG exStyle = GetWindowLongW(hwnd, GWL_EXSTYLE);
        if ((exStyle & WS_EX_TOOLWINDOW) && !(exStyle & WS_EX_APPWINDOW)) return TRUE;
        int cloaked = 0;
        if (SUCCEEDED(DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &cloaked, sizeof(cloaked))) && cloaked != 0) {
            return TRUE;
        }
    }

    if (IsHungAppWindow(hwnd)) return TRUE;

    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    if (pid == 0 || pid == GetCurrentProcessId()) return TRUE;

    HANDLE hProcess = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!hProcess) return TRUE;

    WCHAR exePath[MAX_PATH] = {};
    DWORD size = MAX_PATH;
    if (!QueryFullProcessImageNameW(hProcess, 0, exePath, &size)) {
        exePath[0] = 0;
    }
    CloseHandle(hProcess);

    std::wstring exeLower(exePath);
    for (auto& ch : exeLower) ch = towlower(ch);
    if (exeLower.find(L"viziondeck") != std::wstring::npos ||
        exeLower.find(L"electron.exe") != std::wstring::npos) {
        return TRUE;
    }

    WCHAR title[256] = {};
    GetWindowTextW(hwnd, title, 256);

    auto* apps = reinterpret_cast<std::vector<AppWindowInfo>*>(lParam);
    apps->push_back({ pid, hwnd, std::wstring(title), std::wstring(exePath) });
    return TRUE;
}

Napi::Value GetRunningApps(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    std::vector<AppWindowInfo> apps;
    EnumWindows(EnumWindowsProc, reinterpret_cast<LPARAM>(&apps));

    Napi::Array result = Napi::Array::New(env, apps.size());
    for (size_t i = 0; i < apps.size(); i++) {
        Napi::Object app = Napi::Object::New(env);
        app.Set("pid", Napi::Number::New(env, static_cast<double>(apps[i].pid)));
        app.Set("hwnd", Napi::Number::New(env, static_cast<double>(reinterpret_cast<LONG_PTR>(apps[i].hwnd))));
        app.Set("title", Napi::String::New(env, WStringToUtf8(apps[i].title)));
        app.Set("exe", Napi::String::New(env, WStringToUtf8(apps[i].exePath)));
        result.Set(i, app);
    }
    return result;
}

Napi::Value GetAppIcon(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsNumber()) {
        return Napi::String::New(env, "");
    }

    HWND hwnd = reinterpret_cast<HWND>(static_cast<LONG_PTR>(info[0].As<Napi::Number>().Int64Value()));
    if (!IsWindow(hwnd)) return Napi::String::New(env, "");

    HICON hIcon = nullptr;
    bool destroyIcon = false;

    // Prefer high-res 64x64 icon from the executable resource when available
    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    if (pid) {
        HANDLE hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
        if (hProc) {
            WCHAR exePath[MAX_PATH] = {};
            DWORD sz = MAX_PATH;
            if (QueryFullProcessImageNameW(hProc, 0, exePath, &sz)) {
                HICON hExe = nullptr;
                if (PrivateExtractIconsW(exePath, 0, 64, 64, &hExe, nullptr, 1, 0) > 0 && hExe) {
                    hIcon = hExe;
                    destroyIcon = true;
                }
            }
            CloseHandle(hProc);
        }
    }

    // Fallback to window/class icon (e.g. apps without embedded exe icons like Antigravity IDE)
    DWORD_PTR res = 0;
    if (!hIcon && SendMessageTimeoutW(hwnd, WM_GETICON, ICON_BIG, 0, SMTO_ABORTIFHUNG, 120, &res)) {
        hIcon = reinterpret_cast<HICON>(res);
    }
    if (!hIcon && SendMessageTimeoutW(hwnd, WM_GETICON, ICON_SMALL2, 0, SMTO_ABORTIFHUNG, 120, &res)) {
        hIcon = reinterpret_cast<HICON>(res);
    }
    if (!hIcon) {
        hIcon = reinterpret_cast<HICON>(GetClassLongPtrW(hwnd, GCLP_HICON));
    }
    if (!hIcon) {
        hIcon = reinterpret_cast<HICON>(GetClassLongPtrW(hwnd, GCLP_HICONSM));
    }

    if (!hIcon) return Napi::String::New(env, "");

    std::string b64 = HIconToBase64Png(hIcon);
    if (destroyIcon) DestroyIcon(hIcon);
    return Napi::String::New(env, b64);
}

Napi::Value FocusWindow(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsNumber()) return env.Undefined();

    HWND hwnd = reinterpret_cast<HWND>(static_cast<LONG_PTR>(info[0].As<Napi::Number>().Int64Value()));
    if (!IsWindow(hwnd)) return env.Undefined();

    // Bypass Windows foreground lock (works even from focusable:false Taskbar)
    keybd_event(VK_MENU, 0, 0, 0);
    keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, 0);
    Sleep(35);

    if (IsIconic(hwnd)) {
        ShowWindow(hwnd, SW_RESTORE);
        Sleep(40);
    } else if (!IsWindowVisible(hwnd)) {
        ShowWindow(hwnd, SW_SHOW);
    }
    SwitchToThisWindow(hwnd, TRUE);

    DWORD targetPid = 0;
    GetWindowThreadProcessId(hwnd, &targetPid);
    if (targetPid) AllowSetForegroundWindow(targetPid);
    AllowSetForegroundWindow(ASFW_ANY);
    BringWindowToTop(hwnd);
    SetForegroundWindow(hwnd);

    return env.Undefined();
}

Napi::Value GetForegroundInfo(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    HWND fg = GetForegroundWindow();
    Napi::Object obj = Napi::Object::New(env);

    if (!fg) {
        obj.Set("hwnd", Napi::Number::New(env, 0));
        obj.Set("pid", Napi::Number::New(env, 0));
        obj.Set("className", Napi::String::New(env, ""));
        obj.Set("title", Napi::String::New(env, ""));
        obj.Set("isDesktop", Napi::Boolean::New(env, true));
        obj.Set("isFullscreen", Napi::Boolean::New(env, false));
        return obj;
    }

    DWORD pid = 0;
    GetWindowThreadProcessId(fg, &pid);

    wchar_t cls[128] = {};
    GetClassNameW(fg, cls, 128);
    wchar_t title[256] = {};
    GetWindowTextW(fg, title, 256);

    int cloaked = 0;
    DwmGetWindowAttribute(fg, DWMWA_CLOAKED, &cloaked, sizeof(cloaked));
    LONG exStyle = GetWindowLongW(fg, GWL_EXSTYLE);
    bool isToolOnly = (exStyle & WS_EX_TOOLWINDOW) && !(exStyle & WS_EX_APPWINDOW);
    RECT fgRect = {};
    bool emptyRect = !GetWindowRect(fg, &fgRect) || (fgRect.right <= fgRect.left) || (fgRect.bottom <= fgRect.top);

    bool isDesktop = IsIgnoredClass(cls) ||
                     (pid == GetCurrentProcessId()) ||
                     IsIconic(fg) ||
                     !IsWindowVisible(fg) ||
                     (cloaked != 0) ||
                     isToolOnly ||
                     emptyRect;
    bool isFullscreen = false;

    if (!isDesktop) {
        RECT wr = {};
        if (GetWindowRect(fg, &wr)) {
            HMONITOR hm = MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST);
            MONITORINFO mi = { sizeof(mi) };
            if (GetMonitorInfoW(hm, &mi)) {
                isFullscreen = (wr.left <= mi.rcMonitor.left &&
                                wr.top <= mi.rcMonitor.top &&
                                wr.right >= mi.rcMonitor.right &&
                                wr.bottom >= mi.rcMonitor.bottom);
            }
        }
    }

    obj.Set("hwnd", Napi::Number::New(env, static_cast<double>(reinterpret_cast<LONG_PTR>(fg))));
    obj.Set("pid", Napi::Number::New(env, static_cast<double>(pid)));
    obj.Set("className", Napi::String::New(env, WStringToUtf8(cls)));
    obj.Set("title", Napi::String::New(env, WStringToUtf8(title)));
    obj.Set("isDesktop", Napi::Boolean::New(env, isDesktop));
    obj.Set("isFullscreen", Napi::Boolean::New(env, isFullscreen));
    return obj;
}
