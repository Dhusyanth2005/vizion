// Native WinRT SMTC (System Media Transport Controls) & Core Audio Endpoint Watcher
// Zero PowerShell processes — direct WinRT COM ABI + IMMNotificationClient.
#define WIN32_LEAN_AND_MEAN
#define UNICODE
#define _UNICODE
#define NOMINMAX
#include <windows.h>
#include <roapi.h>
#include <winstring.h>
#include <inspectable.h>
#include <mmdeviceapi.h>
#include <atomic>
#include <mutex>
#include <string>
#include <napi.h>
#include "media_session.h"
#include "utils.h"

// ─── Minimal WinRT ABI COM Interfaces ──────────────────────────────────────

struct IAsyncInfo_WinRT : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE get_Id(unsigned int* id) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_Status(int* status) = 0; // 0=Started, 1=Completed, 2=Canceled, 3=Error
    virtual HRESULT STDMETHODCALLTYPE get_ErrorCode(HRESULT* errorCode) = 0;
    virtual HRESULT STDMETHODCALLTYPE Cancel() = 0;
    virtual HRESULT STDMETHODCALLTYPE Close() = 0;
};

static const IID IID_IAsyncInfo_WinRT =
    { 0x00000036, 0x0000, 0x0000, { 0xC0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x46 } };

template <typename T>
struct IAsyncOperation_WinRT : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE put_Completed(IUnknown* handler) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_Completed(IUnknown** handler) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetResults(T* results) = 0;
};

struct ISMTCTimelineProperties : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE get_StartTime(int64_t* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_EndTime(int64_t* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_MinSeekTime(int64_t* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_MaxSeekTime(int64_t* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_Position(int64_t* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_LastUpdatedTime(int64_t* value) = 0;
};

struct ISMTCPlaybackInfo : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE get_Controls(IInspectable** value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_PlaybackStatus(int* value) = 0; // 4 = Playing
    virtual HRESULT STDMETHODCALLTYPE get_PlaybackType(IInspectable** value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_AutoRepeatMode(IInspectable** value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_PlaybackRate(IInspectable** value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_IsShuffleActive(IInspectable** value) = 0;
};

struct ISMTCMediaProperties : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE get_Title(HSTRING* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_Subtitle(HSTRING* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_AlbumArtist(HSTRING* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_Artist(HSTRING* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_AlbumTitle(HSTRING* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_TrackNumber(int* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_Genres(IInspectable** value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_AlbumTrackCount(int* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_PlaybackType(IInspectable** value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_Thumbnail(IInspectable** value) = 0;
};

struct ISMTCSession : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE get_SourceAppUserModelId(HSTRING* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE TryGetMediaPropertiesAsync(IAsyncOperation_WinRT<ISMTCMediaProperties*>** op) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetTimelineProperties(ISMTCTimelineProperties** value) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetPlaybackInfo(ISMTCPlaybackInfo** value) = 0;
    virtual HRESULT STDMETHODCALLTYPE TryPlayAsync(IAsyncOperation_WinRT<boolean>** op) = 0;
    virtual HRESULT STDMETHODCALLTYPE TryPauseAsync(IAsyncOperation_WinRT<boolean>** op) = 0;
    virtual HRESULT STDMETHODCALLTYPE TryStopAsync(IAsyncOperation_WinRT<boolean>** op) = 0;
    virtual HRESULT STDMETHODCALLTYPE TryRecordAsync(IAsyncOperation_WinRT<boolean>** op) = 0;
    virtual HRESULT STDMETHODCALLTYPE TryFastForwardAsync(IAsyncOperation_WinRT<boolean>** op) = 0;
    virtual HRESULT STDMETHODCALLTYPE TryRewindAsync(IAsyncOperation_WinRT<boolean>** op) = 0;
    virtual HRESULT STDMETHODCALLTYPE TrySkipNextAsync(IAsyncOperation_WinRT<boolean>** op) = 0;
    virtual HRESULT STDMETHODCALLTYPE TrySkipPreviousAsync(IAsyncOperation_WinRT<boolean>** op) = 0;
};

struct ISMTCManager : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE GetCurrentSession(ISMTCSession** session) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetSessions(IInspectable** sessions) = 0;
};

struct ISMTCManagerStatics : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE RequestAsync(IAsyncOperation_WinRT<ISMTCManager*>** op) = 0;
};

static const IID IID_ISMTCManagerStatics =
    { 0x2050C4EE, 0x11A0, 0x57DE, { 0xAE, 0xD7, 0xC9, 0x7C, 0x70, 0x33, 0x82, 0x45 } };

template <typename T>
static bool WaitAsyncOp(IAsyncOperation_WinRT<T>* op, T* outResult, DWORD timeoutMs = 800) {
    if (!op) return false;
    IAsyncInfo_WinRT* info = nullptr;
    if (FAILED(op->QueryInterface(IID_IAsyncInfo_WinRT, reinterpret_cast<void**>(&info))) || !info) {
        return false;
    }

    ULONGLONG start = GetTickCount64();
    int status = 0;
    while (true) {
        if (FAILED(info->get_Status(&status))) {
            info->Release();
            return false;
        }
        if (status != 0) break;
        if (GetTickCount64() - start > timeoutMs) {
            info->Release();
            return false;
        }
        Sleep(1);
    }
    info->Release();
    if (status != 1) return false; // 1 == Completed
    return SUCCEEDED(op->GetResults(outResult));
}

static std::string HStringToUtf8(HSTRING hs) {
    if (!hs) return {};
    UINT32 len = 0;
    const wchar_t* raw = WindowsGetStringRawBuffer(hs, &len);
    if (!raw || len == 0) return {};
    return WStringToUtf8(std::wstring(raw, len));
}

static std::mutex g_smtcMutex;
static ISMTCManager* g_smtcMgr = nullptr;

static ISMTCManager* GetSMTCManager() {
    std::lock_guard<std::mutex> lock(g_smtcMutex);
    if (g_smtcMgr) return g_smtcMgr;

    HRESULT hr = RoInitialize(RO_INIT_MULTITHREADED);
    if (hr == RPC_E_CHANGED_MODE) {
        RoInitialize(RO_INIT_SINGLETHREADED);
    }

    const wchar_t* className = L"Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager";
    HSTRING hClass = nullptr;
    if (FAILED(WindowsCreateString(className, static_cast<UINT32>(wcslen(className)), &hClass))) {
        return nullptr;
    }

    ISMTCManagerStatics* statics = nullptr;
    hr = RoGetActivationFactory(hClass, IID_ISMTCManagerStatics, reinterpret_cast<void**>(&statics));
    WindowsDeleteString(hClass);
    if (FAILED(hr) || !statics) return nullptr;

    IAsyncOperation_WinRT<ISMTCManager*>* op = nullptr;
    if (SUCCEEDED(statics->RequestAsync(&op)) && op) {
        ISMTCManager* mgr = nullptr;
        if (WaitAsyncOp(op, &mgr, 1500) && mgr) {
            g_smtcMgr = mgr;
        }
        op->Release();
    }
    statics->Release();
    return g_smtcMgr;
}

Napi::Value GetCurrentMedia(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    ISMTCManager* mgr = GetSMTCManager();
    if (!mgr) return env.Null();

    ISMTCSession* session = nullptr;
    if (FAILED(mgr->GetCurrentSession(&session)) || !session) {
        return env.Null();
    }

    std::string title, artist, album;
    bool isPlaying = false;
    double durationSec = 0.0;
    double positionSec = 0.0;

    IAsyncOperation_WinRT<ISMTCMediaProperties*>* propsOp = nullptr;
    if (SUCCEEDED(session->TryGetMediaPropertiesAsync(&propsOp)) && propsOp) {
        ISMTCMediaProperties* props = nullptr;
        if (WaitAsyncOp(propsOp, &props, 500) && props) {
            HSTRING hTitle = nullptr, hArtist = nullptr, hAlbum = nullptr;
            if (SUCCEEDED(props->get_Title(&hTitle)) && hTitle) {
                title = HStringToUtf8(hTitle);
                WindowsDeleteString(hTitle);
            }
            if (SUCCEEDED(props->get_Artist(&hArtist)) && hArtist) {
                artist = HStringToUtf8(hArtist);
                WindowsDeleteString(hArtist);
            }
            if (SUCCEEDED(props->get_AlbumTitle(&hAlbum)) && hAlbum) {
                album = HStringToUtf8(hAlbum);
                WindowsDeleteString(hAlbum);
            }
            props->Release();
        }
        propsOp->Release();
    }

    ISMTCPlaybackInfo* pb = nullptr;
    if (SUCCEEDED(session->GetPlaybackInfo(&pb)) && pb) {
        int status = 0;
        if (SUCCEEDED(pb->get_PlaybackStatus(&status))) {
            isPlaying = (status == 4); // GlobalSystemMediaTransportControlsSessionPlaybackStatus_Playing
        }
        pb->Release();
    }

    ISMTCTimelineProperties* tl = nullptr;
    if (SUCCEEDED(session->GetTimelineProperties(&tl)) && tl) {
        int64_t startT = 0, endT = 0, posT = 0;
        tl->get_StartTime(&startT);
        tl->get_EndTime(&endT);
        tl->get_Position(&posT);
        if (endT > startT) {
            durationSec = static_cast<double>(endT - startT) / 10000000.0;
        }
        if (posT > startT) {
            positionSec = static_cast<double>(posT - startT) / 10000000.0;
        }
        tl->Release();
    }

    session->Release();

    if (title.empty() && artist.empty() && !isPlaying) {
        return env.Null();
    }

    Napi::Object result = Napi::Object::New(env);
    result.Set("title", Napi::String::New(env, title));
    result.Set("artist", Napi::String::New(env, artist));
    result.Set("album", Napi::String::New(env, album));
    result.Set("isPlaying", Napi::Boolean::New(env, isPlaying));
    result.Set("albumArt", env.Null());
    result.Set("duration", Napi::Number::New(env, durationSec));
    result.Set("position", Napi::Number::New(env, positionSec));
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

enum class MediaAction { Play, Pause, Next, Prev };

static void DispatchMediaAction(MediaAction action, WORD fallbackVk) {
    ISMTCManager* mgr = GetSMTCManager();
    if (mgr) {
        ISMTCSession* session = nullptr;
        if (SUCCEEDED(mgr->GetCurrentSession(&session)) && session) {
            IAsyncOperation_WinRT<boolean>* op = nullptr;
            HRESULT hr = E_FAIL;
            switch (action) {
                case MediaAction::Play:  hr = session->TryPlayAsync(&op); break;
                case MediaAction::Pause: hr = session->TryPauseAsync(&op); break;
                case MediaAction::Next:  hr = session->TrySkipNextAsync(&op); break;
                case MediaAction::Prev:  hr = session->TrySkipPreviousAsync(&op); break;
            }
            if (SUCCEEDED(hr) && op) {
                boolean ok = FALSE;
                WaitAsyncOp(op, &ok, 400);
                op->Release();
                session->Release();
                if (ok) return;
            } else {
                session->Release();
            }
        }
    }
    SendMediaKey(fallbackVk);
}

Napi::Value MediaPlay(const Napi::CallbackInfo& info) {
    DispatchMediaAction(MediaAction::Play, VK_MEDIA_PLAY_PAUSE);
    return info.Env().Undefined();
}

Napi::Value MediaPause(const Napi::CallbackInfo& info) {
    DispatchMediaAction(MediaAction::Pause, VK_MEDIA_PLAY_PAUSE);
    return info.Env().Undefined();
}

Napi::Value MediaNext(const Napi::CallbackInfo& info) {
    DispatchMediaAction(MediaAction::Next, VK_MEDIA_NEXT_TRACK);
    return info.Env().Undefined();
}

Napi::Value MediaPrev(const Napi::CallbackInfo& info) {
    DispatchMediaAction(MediaAction::Prev, VK_MEDIA_PREV_TRACK);
    return info.Env().Undefined();
}

// ─── Core Audio Default Endpoint Change Watcher (IMMNotificationClient) ────

class EndpointWatcherClient : public IMMNotificationClient {
    std::atomic<LONG> m_ref{1};
public:
    ULONG STDMETHODCALLTYPE AddRef() override { return ++m_ref; }
    ULONG STDMETHODCALLTYPE Release() override {
        LONG r = --m_ref;
        if (r == 0) delete this;
        return r;
    }
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void** ppv) override {
        if (riid == IID_IUnknown || riid == __uuidof(IMMNotificationClient)) {
            *ppv = static_cast<IMMNotificationClient*>(this);
            AddRef();
            return S_OK;
        }
        *ppv = nullptr;
        return E_NOINTERFACE;
    }
    HRESULT STDMETHODCALLTYPE OnDeviceStateChanged(LPCWSTR, DWORD) override { return S_OK; }
    HRESULT STDMETHODCALLTYPE OnDeviceAdded(LPCWSTR) override { return S_OK; }
    HRESULT STDMETHODCALLTYPE OnDeviceRemoved(LPCWSTR) override { return S_OK; }
    HRESULT STDMETHODCALLTYPE OnPropertyValueChanged(LPCWSTR, const PROPERTYKEY) override { return S_OK; }
    HRESULT STDMETHODCALLTYPE OnDefaultDeviceChanged(EDataFlow flow, ERole role, LPCWSTR pwstrDefaultDeviceId) override;
};

static std::atomic<bool> g_epRunning{false};
static Napi::ThreadSafeFunction g_epTsfn;
static IMMDeviceEnumerator* g_epEnum = nullptr;
static EndpointWatcherClient* g_epClient = nullptr;

HRESULT STDMETHODCALLTYPE EndpointWatcherClient::OnDefaultDeviceChanged(EDataFlow flow, ERole role, LPCWSTR pwstrDefaultDeviceId) {
    if (!g_epRunning.load() || flow != eRender || role != eConsole) return S_OK;
    std::string devId = pwstrDefaultDeviceId ? WStringToUtf8(pwstrDefaultDeviceId) : "";
    auto* payload = new std::string(devId);
    if (g_epTsfn.NonBlockingCall(payload, [](Napi::Env env, Napi::Function jsCb, std::string* id) {
        jsCb.Call({ Napi::String::New(env, *id) });
        delete id;
    }) != napi_ok) {
        delete payload;
    }
    return S_OK;
}

Napi::Value StartAudioEndpointWatcher(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsFunction()) return Napi::Boolean::New(env, false);
    if (g_epRunning.load()) return Napi::Boolean::New(env, true);

    HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (hr == RPC_E_CHANGED_MODE) CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);

    if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL,
        __uuidof(IMMDeviceEnumerator), reinterpret_cast<void**>(&g_epEnum))) || !g_epEnum) {
        return Napi::Boolean::New(env, false);
    }

    g_epTsfn = Napi::ThreadSafeFunction::New(env, info[0].As<Napi::Function>(), "VizionDeckAudioEndpoint", 0, 1);
    g_epTsfn.Unref(env);

    g_epClient = new EndpointWatcherClient();
    g_epRunning.store(true);
    if (FAILED(g_epEnum->RegisterEndpointNotificationCallback(g_epClient))) {
        g_epRunning.store(false);
        g_epClient->Release();
        g_epClient = nullptr;
        g_epEnum->Release();
        g_epEnum = nullptr;
        g_epTsfn.Release();
        return Napi::Boolean::New(env, false);
    }
    return Napi::Boolean::New(env, true);
}

Napi::Value StopAudioEndpointWatcher(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (!g_epRunning.exchange(false)) return env.Undefined();
    if (g_epEnum && g_epClient) {
        g_epEnum->UnregisterEndpointNotificationCallback(g_epClient);
    }
    if (g_epClient) { g_epClient->Release(); g_epClient = nullptr; }
    if (g_epEnum) { g_epEnum->Release(); g_epEnum = nullptr; }
    g_epTsfn.Release();
    return env.Undefined();
}

// ─── WinRT UserNotificationListener (Toast Notifications) ──────────────────

template <typename T>
struct IVectorView_WinRT : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE GetAt(uint32_t index, T* item) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_Size(uint32_t* size) = 0;
};

struct IAdaptiveNotificationText_WinRT : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE get_Text(HSTRING* value) = 0;
};

struct INotificationBinding_WinRT : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE get_Template(HSTRING* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE put_Template(HSTRING value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_Language(HSTRING* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE put_Language(HSTRING value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_Hints(IInspectable** value) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetTextElements(IVectorView_WinRT<IAdaptiveNotificationText_WinRT*>** value) = 0;
};

struct INotificationVisual_WinRT : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE get_Language(HSTRING* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE put_Language(HSTRING value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_Bindings(IVectorView_WinRT<INotificationBinding_WinRT*>** value) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetBinding(HSTRING templateName, INotificationBinding_WinRT** value) = 0;
};

struct INotification_WinRT : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE get_ExpirationTime(IInspectable** value) = 0;
    virtual HRESULT STDMETHODCALLTYPE put_ExpirationTime(IInspectable* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_Visual(INotificationVisual_WinRT** value) = 0;
};

struct IAppDisplayInfo_WinRT : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE get_DisplayName(HSTRING* value) = 0;
};

struct IAppInfo_WinRT : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE get_Id(HSTRING* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_AppUserModelId(HSTRING* value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_DisplayInfo(IAppDisplayInfo_WinRT** value) = 0;
};

struct IUserNotification_WinRT : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE get_Notification(INotification_WinRT** value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_AppInfo(IAppInfo_WinRT** value) = 0;
    virtual HRESULT STDMETHODCALLTYPE get_Id(uint32_t* value) = 0;
};

struct IUserNotificationListener_WinRT : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE RequestAccessAsync(IAsyncOperation_WinRT<int>** op) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetAccessStatus(int* status) = 0;
    virtual HRESULT STDMETHODCALLTYPE add_NotificationChanged(IUnknown* handler, int64_t* token) = 0;
    virtual HRESULT STDMETHODCALLTYPE remove_NotificationChanged(int64_t token) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetNotificationsAsync(int kinds, IAsyncOperation_WinRT<IVectorView_WinRT<IUserNotification_WinRT*>*>** op) = 0;
};

struct IUserNotificationListenerStatics_WinRT : public IInspectable {
    virtual HRESULT STDMETHODCALLTYPE get_Current(IUserNotificationListener_WinRT** value) = 0;
};

static const IID IID_IUserNotificationListenerStatics =
    { 0xFF6123CF, 0x4386, 0x4AA3, { 0xB7, 0x3D, 0xB8, 0x04, 0xE5, 0xB6, 0x3B, 0x23 } };

static std::mutex g_notifMutex;
static IUserNotificationListener_WinRT* g_notifListener = nullptr;
static bool g_notifAccessRequested = false;

static IUserNotificationListener_WinRT* GetNotifListener() {
    std::lock_guard<std::mutex> lock(g_notifMutex);
    if (g_notifListener) return g_notifListener;

    HRESULT hr = RoInitialize(RO_INIT_MULTITHREADED);
    if (hr == RPC_E_CHANGED_MODE) RoInitialize(RO_INIT_SINGLETHREADED);

    const wchar_t* className = L"Windows.UI.Notifications.Management.UserNotificationListener";
    HSTRING hClass = nullptr;
    if (FAILED(WindowsCreateString(className, static_cast<UINT32>(wcslen(className)), &hClass))) {
        return nullptr;
    }

    IUserNotificationListenerStatics_WinRT* statics = nullptr;
    hr = RoGetActivationFactory(hClass, IID_IUserNotificationListenerStatics, reinterpret_cast<void**>(&statics));
    WindowsDeleteString(hClass);
    if (FAILED(hr) || !statics) return nullptr;

    IUserNotificationListener_WinRT* listener = nullptr;
    if (SUCCEEDED(statics->get_Current(&listener)) && listener) {
        g_notifListener = listener;
    }
    statics->Release();

    if (g_notifListener && !g_notifAccessRequested) {
        g_notifAccessRequested = true;
        IAsyncOperation_WinRT<int>* op = nullptr;
        if (SUCCEEDED(g_notifListener->RequestAccessAsync(&op)) && op) {
            int access = 0;
            WaitAsyncOp(op, &access, 1000);
            op->Release();
        }
    }
    return g_notifListener;
}

Napi::Value GetNotifications(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    Napi::Array out = Napi::Array::New(env, 0);

    IUserNotificationListener_WinRT* listener = GetNotifListener();
    if (!listener) return out;

    int status = 0;
    if (FAILED(listener->GetAccessStatus(&status)) || status != 1) { // 1 = Allowed
        return out;
    }

    IAsyncOperation_WinRT<IVectorView_WinRT<IUserNotification_WinRT*>*>* op = nullptr;
    if (FAILED(listener->GetNotificationsAsync(1 /* Toast */, &op)) || !op) {
        return out;
    }

    IVectorView_WinRT<IUserNotification_WinRT*>* list = nullptr;
    if (!WaitAsyncOp(op, &list, 500) || !list) {
        op->Release();
        return out;
    }
    op->Release();

    uint32_t count = 0;
    list->get_Size(&count);
    uint32_t outIdx = 0;

    for (uint32_t i = 0; i < count; i++) {
        IUserNotification_WinRT* un = nullptr;
        if (FAILED(list->GetAt(i, &un)) || !un) continue;

        uint32_t id = 0;
        un->get_Id(&id);

        std::string appName;
        IAppInfo_WinRT* appInfo = nullptr;
        if (SUCCEEDED(un->get_AppInfo(&appInfo)) && appInfo) {
            IAppDisplayInfo_WinRT* disp = nullptr;
            if (SUCCEEDED(appInfo->get_DisplayInfo(&disp)) && disp) {
                HSTRING hApp = nullptr;
                if (SUCCEEDED(disp->get_DisplayName(&hApp)) && hApp) {
                    appName = HStringToUtf8(hApp);
                    WindowsDeleteString(hApp);
                }
                disp->Release();
            }
            appInfo->Release();
        }

        std::string title, body;
        INotification_WinRT* notif = nullptr;
        if (SUCCEEDED(un->get_Notification(&notif)) && notif) {
            INotificationVisual_WinRT* vis = nullptr;
            if (SUCCEEDED(notif->get_Visual(&vis)) && vis) {
                HSTRING hTmpl = nullptr;
                const wchar_t* tmpl = L"ToastGeneric";
                if (SUCCEEDED(WindowsCreateString(tmpl, static_cast<UINT32>(wcslen(tmpl)), &hTmpl))) {
                    INotificationBinding_WinRT* binding = nullptr;
                    if (SUCCEEDED(vis->GetBinding(hTmpl, &binding)) && binding) {
                        IVectorView_WinRT<IAdaptiveNotificationText_WinRT*>* texts = nullptr;
                        if (SUCCEEDED(binding->GetTextElements(&texts)) && texts) {
                            uint32_t tCount = 0;
                            texts->get_Size(&tCount);
                            for (uint32_t j = 0; j < tCount; j++) {
                                IAdaptiveNotificationText_WinRT* tEl = nullptr;
                                if (SUCCEEDED(texts->GetAt(j, &tEl)) && tEl) {
                                    HSTRING ht = nullptr;
                                    if (SUCCEEDED(tEl->get_Text(&ht)) && ht) {
                                        std::string txt = HStringToUtf8(ht);
                                        WindowsDeleteString(ht);
                                        if (j == 0) title = txt;
                                        else if (!txt.empty()) {
                                            if (!body.empty()) body += " ";
                                            body += txt;
                                        }
                                    }
                                    tEl->Release();
                                }
                            }
                            texts->Release();
                        }
                        binding->Release();
                    }
                    WindowsDeleteString(hTmpl);
                }
                vis->Release();
            }
            notif->Release();
        }

        un->Release();

        if (!title.empty() || !body.empty()) {
            Napi::Object item = Napi::Object::New(env);
            item.Set("id", Napi::Number::New(env, static_cast<double>(id)));
            item.Set("app", Napi::String::New(env, appName));
            item.Set("title", Napi::String::New(env, title));
            item.Set("body", Napi::String::New(env, body));
            out.Set(outIdx++, item);
        }
    }

    list->Release();
    return out;
}
