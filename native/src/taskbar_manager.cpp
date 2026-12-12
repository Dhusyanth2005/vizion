#define WIN32_LEAN_AND_MEAN
#define UNICODE
#define _UNICODE
#include <windows.h>
#include <shellapi.h>
#include <psapi.h>
#include <tlhelp32.h>
#include <commctrl.h>
#include <gdiplus.h>
#include <vector>
#include <string>
#include <sstream>
#include <napi.h>
#include "taskbar_manager.h"
#include "utils.h"

#pragma comment(lib, "gdiplus.lib")
#pragma comment(lib, "psapi.lib")

// Hide the native Windows taskbar by finding Shell_TrayWnd and hiding it
Napi::Value HideWindowsTaskbar(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    HWND taskbarHwnd = FindWindow(L"Shell_TrayWnd", nullptr);
    if (taskbarHwnd) {
        ShowWindow(taskbarHwnd, SW_HIDE);
        // Also hide secondary taskbars on multi-monitor setups
        HWND secondaryTaskbar = FindWindow(L"Shell_SecondaryTrayWnd", nullptr);
        while (secondaryTaskbar) {
            ShowWindow(secondaryTaskbar, SW_HIDE);
            secondaryTaskbar = FindWindowEx(nullptr, secondaryTaskbar, L"Shell_SecondaryTrayWnd", nullptr);
        }
    }
    return env.Undefined();
}

// Restore the native Windows taskbar
Napi::Value ShowWindowsTaskbar(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    HWND taskbarHwnd = FindWindow(L"Shell_TrayWnd", nullptr);
    if (taskbarHwnd) {
        ShowWindow(taskbarHwnd, SW_SHOW);
        HWND secondaryTaskbar = FindWindow(L"Shell_SecondaryTrayWnd", nullptr);
        while (secondaryTaskbar) {
            ShowWindow(secondaryTaskbar, SW_SHOW);
            secondaryTaskbar = FindWindowEx(nullptr, secondaryTaskbar, L"Shell_SecondaryTrayWnd", nullptr);
        }
    }
    return env.Undefined();
}

struct AppWindowInfo {
    DWORD pid;
    HWND hwnd;
    std::wstring title;
    std::wstring exePath;
};

static BOOL CALLBACK EnumWindowsProc(HWND hwnd, LPARAM lParam) {
    if (!IsWindowVisible(hwnd)) return TRUE;
    if (GetWindowTextLength(hwnd) == 0) return TRUE;

    // Filter out tool windows and popup windows without WS_CAPTION
    LONG style = GetWindowLong(hwnd, GWL_STYLE);
    LONG exStyle = GetWindowLong(hwnd, GWL_EXSTYLE);
    if (exStyle & WS_EX_TOOLWINDOW) return TRUE;
    if (!(style & WS_CAPTION)) return TRUE;

    // Skip minimized windows that are ghost windows
    if (IsHungAppWindow(hwnd)) return TRUE;

    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    if (pid == 0) return TRUE;

    // Get process name
    HANDLE hProcess = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!hProcess) return TRUE;

    WCHAR exePath[MAX_PATH] = {};
    DWORD size = MAX_PATH;
    QueryFullProcessImageName(hProcess, 0, exePath, &size);
    CloseHandle(hProcess);

    // Get window title
    WCHAR title[256] = {};
    GetWindowText(hwnd, title, 256);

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
        app.Set("pid", Napi::Number::New(env, (double)apps[i].pid));
        app.Set("hwnd", Napi::Number::New(env, (double)(LONG_PTR)apps[i].hwnd));
        app.Set("title", Napi::String::New(env, WStringToUtf8(apps[i].title)));
        app.Set("exe", Napi::String::New(env, WStringToUtf8(apps[i].exePath)));
        result.Set(i, app);
    }
    return result;
}

// Extract app icon from HWND and return as base64 PNG
Napi::Value GetAppIcon(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsNumber()) {
        return env.Null();
    }

    HWND hwnd = (HWND)(LONG_PTR)info[0].As<Napi::Number>().Int64Value();
    HICON hIcon = (HICON)SendMessage(hwnd, WM_GETICON, ICON_BIG, 0);
    if (!hIcon) {
        hIcon = (HICON)GetClassLongPtr(hwnd, GCLP_HICON);
    }
    if (!hIcon) return env.Null();

    // Convert HICON to base64 PNG using GDI+
    std::string b64 = HIconToBase64Png(hIcon);
    return Napi::String::New(env, b64);
}

Napi::Value FocusWindow(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsNumber()) return env.Undefined();

    HWND hwnd = (HWND)(LONG_PTR)info[0].As<Napi::Number>().Int64Value();
    if (IsIconic(hwnd)) ShowWindow(hwnd, SW_RESTORE);
    SetForegroundWindow(hwnd);
    return env.Undefined();
}
