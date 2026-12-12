// Windows Media Session integration via SMTC (System Media Transport Controls)
// Uses Windows Runtime APIs via C++/WinRT or raw COM
#define WIN32_LEAN_AND_MEAN
#define UNICODE
#define _UNICODE
#define NOMINMAX
#include <windows.h>
#include <winstring.h>
#include <roapi.h>
#include <wrl/client.h>
#include <wrl/wrappers/corewrappers.h>
#include <string>
#include <vector>
#include <sstream>
#include <napi.h>
#include "media_session.h"
#include "utils.h"

#pragma comment(lib, "runtimeobject.lib")
#pragma comment(lib, "ole32.lib")

// We use the Windows.Media.Control namespace via raw WinRT COM interop
// to get the GlobalSystemMediaTransportControlsSessionManager

// Helper: execute a PowerShell command to get media info (fallback approach)
// that works without C++/WinRT headers installed in every build environment.
static std::string RunPSCommand(const std::wstring& cmd) {
    // Create a pipe for stdout
    SECURITY_ATTRIBUTES sa = { sizeof(sa), nullptr, TRUE };
    HANDLE hRead, hWrite;
    if (!CreatePipe(&hRead, &hWrite, &sa, 0)) return {};

    STARTUPINFOW si = {};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
    si.hStdOutput = hWrite;
    si.hStdError = hWrite;
    si.wShowWindow = SW_HIDE;

    PROCESS_INFORMATION pi = {};
    std::wstring fullCmd = L"powershell -NoProfile -NonInteractive -Command \"" + cmd + L"\"";
    std::vector<WCHAR> cmdBuf(fullCmd.begin(), fullCmd.end());
    cmdBuf.push_back(0);

    BOOL ok = CreateProcessW(nullptr, cmdBuf.data(), nullptr, nullptr, TRUE,
        CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi);
    CloseHandle(hWrite);
    if (!ok) { CloseHandle(hRead); return {}; }

    std::string result;
    char buf[256];
    DWORD read;
    while (ReadFile(hRead, buf, sizeof(buf) - 1, &read, nullptr) && read > 0) {
        buf[read] = 0;
        result += buf;
    }
    CloseHandle(hRead);
    WaitForSingleObject(pi.hProcess, 5000);
    CloseHandle(pi.hProcess);
    CloseHandle(pi.hThread);

    // Trim trailing whitespace
    while (!result.empty() && (result.back() == '\r' || result.back() == '\n' || result.back() == ' '))
        result.pop_back();
    return result;
}

// Use PowerShell + Windows.Media.Control to query current media session
Napi::Value GetCurrentMedia(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();

    // PowerShell script to get media info via SMTC
    std::wstring ps = LR"(
$session = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]::RequestAsync().GetAwaiter().GetResult().GetCurrentSession()
if ($session -eq $null) { 'NULL'; exit }
$props = $session.TryGetMediaPropertiesAsync().GetAwaiter().GetResult()
$pb = $session.GetPlaybackInfo()
$status = if ($pb.PlaybackStatus -eq 'Playing') { 'true' } else { 'false' }
"$($props.Title)|$($props.Artist)|$($props.AlbumTitle)|$status"
)";

    std::string raw = RunPSCommand(ps);
    if (raw.empty() || raw == "NULL") return env.Null();

    // Parse "title|artist|album|isPlaying"
    std::vector<std::string> parts;
    std::istringstream ss(raw);
    std::string part;
    while (std::getline(ss, part, '|')) parts.push_back(part);
    if (parts.size() < 4) return env.Null();

    Napi::Object result = Napi::Object::New(env);
    result.Set("title", Napi::String::New(env, parts[0]));
    result.Set("artist", Napi::String::New(env, parts[1]));
    result.Set("album", Napi::String::New(env, parts[2]));
    result.Set("isPlaying", Napi::Boolean::New(env, parts[3] == "true"));
    result.Set("albumArt", env.Null());
    result.Set("duration", Napi::Number::New(env, 0));
    result.Set("position", Napi::Number::New(env, 0));
    return result;
}

static void SendMediaKey(WORD vk) {
    INPUT input[2] = {};
    input[0].type = INPUT_KEYBOARD;
    input[0].ki.wVk = vk;
    input[1].type = INPUT_KEYBOARD;
    input[1].ki.wVk = vk;
    input[1].ki.dwFlags = KEYEVENTF_KEYUP;
    SendInput(2, input, sizeof(INPUT));
}

Napi::Value MediaPlay(const Napi::CallbackInfo& info) {
    SendMediaKey(VK_MEDIA_PLAY_PAUSE);
    return info.Env().Undefined();
}

Napi::Value MediaPause(const Napi::CallbackInfo& info) {
    SendMediaKey(VK_MEDIA_PLAY_PAUSE);
    return info.Env().Undefined();
}

Napi::Value MediaNext(const Napi::CallbackInfo& info) {
    SendMediaKey(VK_MEDIA_NEXT_TRACK);
    return info.Env().Undefined();
}

Napi::Value MediaPrev(const Napi::CallbackInfo& info) {
    SendMediaKey(VK_MEDIA_PREV_TRACK);
    return info.Env().Undefined();
}
