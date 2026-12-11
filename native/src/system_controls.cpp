#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <iphlpapi.h>
#include <mmdeviceapi.h>
#include <endpointvolume.h>
#include <audiopolicy.h>
#include <physicalmonitorenumerationapi.h>
#include <highlevelmonitorconfigurationapi.h>
#include <wlanapi.h>
#include <bluetoothapis.h>
#include <powrprof.h>
#include <wbemidl.h>
#include <shellapi.h>
#include <string>
#include <vector>
#include <algorithm>
#include <napi.h>
#include "system_controls.h"
#include "utils.h"

#ifdef __MINGW32__
// MinGW's endpointvolume.h forward-declares IAudioMeterInformation without defining its vtable
MIDL_INTERFACE("C02216F6-8C67-4B5B-9D00-D008E73E0064")
IAudioMeterInformation_MinGW : public IUnknown {
    virtual HRESULT STDMETHODCALLTYPE GetPeakValue(float* pfPeak) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetMeteringChannelCount(UINT* pnChannelCount) = 0;
    virtual HRESULT STDMETHODCALLTYPE GetChannelsPeakValues(UINT32 u32ChannelCount, float* afPeakValues) = 0;
    virtual HRESULT STDMETHODCALLTYPE QueryHardwareSupport(DWORD* pdwHardwareSupportMask) = 0;
};
static const IID IID_IAudioMeterInformation_MinGW =
    { 0xC02216F6, 0x8C67, 0x4B5B, { 0x9D, 0x00, 0xD0, 0x08, 0xE7, 0x3E, 0x00, 0x64 } };
#define IAudioMeterInformation IAudioMeterInformation_MinGW
#define IID_IAudioMeterInformation_Use IID_IAudioMeterInformation_MinGW
#else
#define IID_IAudioMeterInformation_Use IID_IAudioMeterInformation_Use
#endif

static void EnsureComInit() {
    HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (hr == RPC_E_CHANGED_MODE) {
        CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    }
}

// ─── Volume & Audio via Core Audio (WASAPI) ────────────────────────────────

static IMMDevice* GetDefaultRenderDevice() {
    EnsureComInit();
    IMMDeviceEnumerator* pEnum = nullptr;
    if (FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL,
        __uuidof(IMMDeviceEnumerator), reinterpret_cast<void**>(&pEnum))) || !pEnum) {
        return nullptr;
    }
    IMMDevice* pDevice = nullptr;
    pEnum->GetDefaultAudioEndpoint(eRender, eConsole, &pDevice);
    pEnum->Release();
    return pDevice;
}

static IAudioEndpointVolume* GetAudioEndpoint() {
    IMMDevice* pDevice = GetDefaultRenderDevice();
    if (!pDevice) return nullptr;
    IAudioEndpointVolume* pVolume = nullptr;
    pDevice->Activate(__uuidof(IAudioEndpointVolume), CLSCTX_ALL, nullptr, reinterpret_cast<void**>(&pVolume));
    pDevice->Release();
    return pVolume;
}

Napi::Value GetVolume(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    IAudioEndpointVolume* pVolume = GetAudioEndpoint();
    if (!pVolume) return Napi::Number::New(env, 50);

    float level = 0.0f;
    pVolume->GetMasterVolumeLevelScalar(&level);
    pVolume->Release();
    return Napi::Number::New(env, static_cast<double>(level * 100.0f));
}

Napi::Value SetVolume(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsNumber()) return env.Undefined();

    float level = static_cast<float>(info[0].As<Napi::Number>().DoubleValue() / 100.0);
    if (level < 0.0f) level = 0.0f;
    if (level > 1.0f) level = 1.0f;

    IAudioEndpointVolume* pVolume = GetAudioEndpoint();
    if (pVolume) {
        pVolume->SetMasterVolumeLevelScalar(level, nullptr);
        pVolume->Release();
    }
    return env.Undefined();
}

Napi::Value GetMuted(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    IAudioEndpointVolume* pVolume = GetAudioEndpoint();
    if (!pVolume) return Napi::Boolean::New(env, false);
    BOOL muted = FALSE;
    pVolume->GetMute(&muted);
    pVolume->Release();
    return Napi::Boolean::New(env, muted != FALSE);
}

Napi::Value SetMuted(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsBoolean()) return env.Undefined();
    BOOL muted = info[0].As<Napi::Boolean>().Value() ? TRUE : FALSE;
    IAudioEndpointVolume* pVolume = GetAudioEndpoint();
    if (pVolume) {
        pVolume->SetMute(muted, nullptr);
        pVolume->Release();
    }
    return env.Undefined();
}

Napi::Value GetAudioPeak(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    IMMDevice* pDevice = GetDefaultRenderDevice();
    if (!pDevice) return Napi::Number::New(env, 0);

    IAudioMeterInformation* pMeter = nullptr;
    float peak = 0.0f;
    if (SUCCEEDED(pDevice->Activate(IID_IAudioMeterInformation_Use, CLSCTX_ALL, nullptr,
        reinterpret_cast<void**>(&pMeter))) && pMeter) {
        pMeter->GetPeakValue(&peak);
        pMeter->Release();
    }
    pDevice->Release();
    return Napi::Number::New(env, static_cast<double>(peak));
}

Napi::Value GetDefaultAudioDeviceId(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    IMMDevice* pDevice = GetDefaultRenderDevice();
    if (!pDevice) return Napi::String::New(env, "");
    LPWSTR id = nullptr;
    std::string out;
    if (SUCCEEDED(pDevice->GetId(&id)) && id) {
        out = WStringToUtf8(id);
        CoTaskMemFree(id);
    }
    pDevice->Release();
    return Napi::String::New(env, out);
}

Napi::Value IsProcessAudioPlaying(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsArray()) return Napi::Boolean::New(env, false);

    Napi::Array arr = info[0].As<Napi::Array>();
    std::vector<std::wstring> targets;
    for (uint32_t i = 0; i < arr.Length(); i++) {
        Napi::Value v = arr.Get(i);
        if (v.IsString()) {
            std::wstring s = Utf8ToWString(v.As<Napi::String>().Utf8Value());
            for (auto& ch : s) ch = towlower(ch);
            if (!s.empty()) targets.push_back(s);
        }
    }
    if (targets.empty()) return Napi::Boolean::New(env, false);

    IMMDevice* pDevice = GetDefaultRenderDevice();
    if (!pDevice) return Napi::Boolean::New(env, false);

    bool playing = false;
    IAudioSessionManager2* pMgr = nullptr;
    if (SUCCEEDED(pDevice->Activate(__uuidof(IAudioSessionManager2), CLSCTX_ALL, nullptr,
        reinterpret_cast<void**>(&pMgr))) && pMgr) {
        IAudioSessionEnumerator* pEnum = nullptr;
        if (SUCCEEDED(pMgr->GetSessionEnumerator(&pEnum)) && pEnum) {
            int count = 0;
            pEnum->GetCount(&count);
            for (int i = 0; i < count && !playing; i++) {
                IAudioSessionControl* pCtrl = nullptr;
                if (FAILED(pEnum->GetSession(i, &pCtrl)) || !pCtrl) continue;
                AudioSessionState state = AudioSessionStateInactive;
                pCtrl->GetState(&state);
                if (state == AudioSessionStateActive) {
                    IAudioSessionControl2* pCtrl2 = nullptr;
                    if (SUCCEEDED(pCtrl->QueryInterface(__uuidof(IAudioSessionControl2),
                        reinterpret_cast<void**>(&pCtrl2))) && pCtrl2) {
                        DWORD pid = 0;
                        pCtrl2->GetProcessId(&pid);
                        if (pid != 0) {
                            HANDLE hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
                            if (hProc) {
                                WCHAR exePath[MAX_PATH] = {};
                                DWORD sz = MAX_PATH;
                                if (QueryFullProcessImageNameW(hProc, 0, exePath, &sz)) {
                                    std::wstring exeLower(exePath);
                                    for (auto& ch : exeLower) ch = towlower(ch);
                                    bool matched = false;
                                    for (const auto& t : targets) {
                                        if (exeLower.find(t) != std::wstring::npos) {
                                            matched = true;
                                            break;
                                        }
                                    }
                                    if (matched) {
                                        IAudioMeterInformation* pMeter = nullptr;
                                        if (SUCCEEDED(pCtrl->QueryInterface(IID_IAudioMeterInformation_Use,
                                            reinterpret_cast<void**>(&pMeter))) && pMeter) {
                                            float pk = 0.0f;
                                            pMeter->GetPeakValue(&pk);
                                            pMeter->Release();
                                            if (pk > 0.0001f) playing = true;
                                        } else {
                                            playing = true;
                                        }
                                    }
                                }
                                CloseHandle(hProc);
                            }
                        }
                        pCtrl2->Release();
                    }
                }
                pCtrl->Release();
            }
            pEnum->Release();
        }
        pMgr->Release();
    }
    pDevice->Release();
    return Napi::Boolean::New(env, playing);
}

// ─── Brightness via WMI (Laptop) with DXVA2 Fallback (External) ────────────

static bool GetWmiBrightness(int& outVal) {
    EnsureComInit();
    IWbemLocator* pLoc = nullptr;
    if (FAILED(CoCreateInstance(CLSID_WbemLocator, nullptr, CLSCTX_INPROC_SERVER,
        IID_IWbemLocator, reinterpret_cast<void**>(&pLoc))) || !pLoc) {
        return false;
    }

    IWbemServices* pSvc = nullptr;
    BSTR ns = SysAllocString(L"ROOT\\WMI");
    HRESULT hr = pLoc->ConnectServer(ns, nullptr, nullptr, nullptr, 0, nullptr, nullptr, &pSvc);
    SysFreeString(ns);
    pLoc->Release();
    if (FAILED(hr) || !pSvc) return false;

    CoSetProxyBlanket(pSvc, RPC_C_AUTHN_WINNT, RPC_C_AUTHZ_NONE, nullptr,
        RPC_C_AUTHN_LEVEL_CALL, RPC_C_IMP_LEVEL_IMPERSONATE, nullptr, EOAC_NONE);

    IEnumWbemClassObject* pEnum = nullptr;
    BSTR wql = SysAllocString(L"WQL");
    BSTR query = SysAllocString(L"SELECT CurrentBrightness FROM WmiMonitorBrightness");
    hr = pSvc->ExecQuery(wql, query, WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY, nullptr, &pEnum);
    SysFreeString(wql);
    SysFreeString(query);

    bool ok = false;
    if (SUCCEEDED(hr) && pEnum) {
        IWbemClassObject* pObj = nullptr;
        ULONG uRet = 0;
        if (pEnum->Next(WBEM_INFINITE, 1, &pObj, &uRet) == S_OK && uRet > 0) {
            VARIANT vt;
            VariantInit(&vt);
            if (SUCCEEDED(pObj->Get(L"CurrentBrightness", 0, &vt, nullptr, nullptr))) {
                if (vt.vt == VT_UI1) { outVal = vt.bVal; ok = true; }
                else if (vt.vt == VT_I4) { outVal = vt.lVal; ok = true; }
            }
            VariantClear(&vt);
            pObj->Release();
        }
        pEnum->Release();
    }
    pSvc->Release();
    return ok;
}

static bool SetWmiBrightness(int level) {
    EnsureComInit();
    IWbemLocator* pLoc = nullptr;
    if (FAILED(CoCreateInstance(CLSID_WbemLocator, nullptr, CLSCTX_INPROC_SERVER,
        IID_IWbemLocator, reinterpret_cast<void**>(&pLoc))) || !pLoc) {
        return false;
    }

    IWbemServices* pSvc = nullptr;
    BSTR ns = SysAllocString(L"ROOT\\WMI");
    HRESULT hr = pLoc->ConnectServer(ns, nullptr, nullptr, nullptr, 0, nullptr, nullptr, &pSvc);
    SysFreeString(ns);
    pLoc->Release();
    if (FAILED(hr) || !pSvc) return false;

    CoSetProxyBlanket(pSvc, RPC_C_AUTHN_WINNT, RPC_C_AUTHZ_NONE, nullptr,
        RPC_C_AUTHN_LEVEL_CALL, RPC_C_IMP_LEVEL_IMPERSONATE, nullptr, EOAC_NONE);

    IEnumWbemClassObject* pEnum = nullptr;
    BSTR wql = SysAllocString(L"WQL");
    BSTR query = SysAllocString(L"SELECT __PATH FROM WmiMonitorBrightnessMethods");
    hr = pSvc->ExecQuery(wql, query, WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY, nullptr, &pEnum);
    SysFreeString(wql);
    SysFreeString(query);

    bool ok = false;
    if (SUCCEEDED(hr) && pEnum) {
        IWbemClassObject* pObj = nullptr;
        ULONG uRet = 0;
        if (pEnum->Next(WBEM_INFINITE, 1, &pObj, &uRet) == S_OK && uRet > 0) {
            VARIANT vtPath;
            VariantInit(&vtPath);
            if (SUCCEEDED(pObj->Get(L"__PATH", 0, &vtPath, nullptr, nullptr)) && vtPath.vt == VT_BSTR) {
                BSTR clsName = SysAllocString(L"WmiMonitorBrightnessMethods");
                BSTR methName = SysAllocString(L"WbmSetBrightness");
                SysFreeString(methName);
                methName = SysAllocString(L"WmiSetBrightness");

                IWbemClassObject* pClass = nullptr;
                if (SUCCEEDED(pSvc->GetObject(clsName, 0, nullptr, &pClass, nullptr)) && pClass) {
                    IWbemClassObject* pInSig = nullptr;
                    if (SUCCEEDED(pClass->GetMethod(methName, 0, &pInSig, nullptr)) && pInSig) {
                        IWbemClassObject* pInInst = nullptr;
                        if (SUCCEEDED(pInSig->SpawnInstance(0, &pInInst)) && pInInst) {
                            VARIANT vTimeout; VariantInit(&vTimeout);
                            vTimeout.vt = VT_I4; vTimeout.lVal = 1;
                            pInInst->Put(L"Timeout", 0, &vTimeout, 0);

                            VARIANT vBri; VariantInit(&vBri);
                            vBri.vt = VT_UI1; vBri.bVal = static_cast<BYTE>(level);
                            pInInst->Put(L"Brightness", 0, &vBri, 0);

                            IWbemClassObject* pOut = nullptr;
                            if (SUCCEEDED(pSvc->ExecMethod(vtPath.bstrVal, methName, 0, nullptr, pInInst, &pOut, nullptr))) {
                                ok = true;
                                if (pOut) pOut->Release();
                            }
                            pInInst->Release();
                        }
                        pInSig->Release();
                    }
                    pClass->Release();
                }
                SysFreeString(clsName);
                SysFreeString(methName);
            }
            VariantClear(&vtPath);
            pObj->Release();
        }
        pEnum->Release();
    }
    pSvc->Release();
    return ok;
}

Napi::Value GetBrightness(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    int wmiVal = 0;
    if (GetWmiBrightness(wmiVal)) {
        return Napi::Number::New(env, static_cast<double>(wmiVal));
    }

    HMONITOR hMonitor = MonitorFromPoint({ 0, 0 }, MONITOR_DEFAULTTOPRIMARY);
    DWORD numPhysical = 0;
    if (!GetNumberOfPhysicalMonitorsFromHMONITOR(hMonitor, &numPhysical) || numPhysical == 0)
        return Napi::Number::New(env, 80);

    std::vector<PHYSICAL_MONITOR> monitors(numPhysical);
    GetPhysicalMonitorsFromHMONITOR(hMonitor, numPhysical, monitors.data());

    DWORD minB = 0, curB = 80, maxB = 100;
    GetMonitorBrightness(monitors[0].hPhysicalMonitor, &minB, &curB, &maxB);
    DestroyPhysicalMonitors(numPhysical, monitors.data());

    double normalized = maxB > minB
        ? static_cast<double>(curB - minB) / (maxB - minB) * 100.0
        : 80.0;
    return Napi::Number::New(env, normalized);
}

Napi::Value SetBrightness(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsNumber()) return env.Undefined();

    int level = static_cast<int>(info[0].As<Napi::Number>().DoubleValue());
    if (level < 0) level = 0;
    if (level > 100) level = 100;

    if (SetWmiBrightness(level)) {
        return env.Undefined();
    }

    HMONITOR hMonitor = MonitorFromPoint({ 0, 0 }, MONITOR_DEFAULTTOPRIMARY);
    DWORD numPhysical = 0;
    if (!GetNumberOfPhysicalMonitorsFromHMONITOR(hMonitor, &numPhysical) || numPhysical == 0)
        return env.Undefined();

    std::vector<PHYSICAL_MONITOR> monitors(numPhysical);
    GetPhysicalMonitorsFromHMONITOR(hMonitor, numPhysical, monitors.data());

    DWORD minB = 0, curB = 0, maxB = 100;
    GetMonitorBrightness(monitors[0].hPhysicalMonitor, &minB, &curB, &maxB);
    DWORD newLevel = static_cast<DWORD>(minB + (level / 100.0) * (maxB - minB));
    SetMonitorBrightness(monitors[0].hPhysicalMonitor, newLevel);
    DestroyPhysicalMonitors(numPhysical, monitors.data());
    return env.Undefined();
}

// ─── Battery ───────────────────────────────────────────────────────────────

Napi::Value GetBattery(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    SYSTEM_POWER_STATUS status = {};
    GetSystemPowerStatus(&status);

    Napi::Object result = Napi::Object::New(env);
    int pct = (status.BatteryLifePercent == 255) ? 100 : static_cast<int>(status.BatteryLifePercent);
    result.Set("percentage", Napi::Number::New(env, static_cast<double>(pct)));
    result.Set("isCharging", Napi::Boolean::New(env, status.ACLineStatus == 1));
    result.Set("timeRemaining", Napi::Number::New(env, static_cast<double>(status.BatteryLifeTime)));
    result.Set("batterySaver", Napi::Boolean::New(env, (status.SystemStatusFlag & 1) != 0));
    return result;
}

// ─── Wi-Fi & Ethernet via WlanApi + IPHlpApi ───────────────────────────────

static bool HasConnectedEthernet() {
    ULONG bufLen = 15000;
    std::vector<BYTE> buf(bufLen);
    auto* pAddrs = reinterpret_cast<PIP_ADAPTER_ADDRESSES>(buf.data());
    if (GetAdaptersAddresses(AF_UNSPEC, GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER,
        nullptr, pAddrs, &bufLen) == ERROR_BUFFER_OVERFLOW) {
        buf.resize(bufLen);
        pAddrs = reinterpret_cast<PIP_ADAPTER_ADDRESSES>(buf.data());
    }
    if (GetAdaptersAddresses(AF_UNSPEC, GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER,
        nullptr, pAddrs, &bufLen) != NO_ERROR) {
        return false;
    }
    for (auto* p = pAddrs; p != nullptr; p = p->Next) {
        if (p->IfType == IF_TYPE_ETHERNET_CSMACD && p->OperStatus == IfOperStatusUp) {
            return true;
        }
    }
    return false;
}

Napi::Value GetWifiStatus(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    Napi::Object result = Napi::Object::New(env);
    result.Set("connected", Napi::Boolean::New(env, false));
    result.Set("ethernetConnected", Napi::Boolean::New(env, HasConnectedEthernet()));
    result.Set("ssid", Napi::String::New(env, ""));
    result.Set("signalStrength", Napi::Number::New(env, 0));
    result.Set("enabled", Napi::Boolean::New(env, false));

    HANDLE hClient = nullptr;
    DWORD dwNegotiatedVersion = 0;
    if (WlanOpenHandle(2, nullptr, &dwNegotiatedVersion, &hClient) != ERROR_SUCCESS)
        return result;

    PWLAN_INTERFACE_INFO_LIST pIfList = nullptr;
    if (WlanEnumInterfaces(hClient, nullptr, &pIfList) != ERROR_SUCCESS) {
        WlanCloseHandle(hClient, nullptr);
        return result;
    }

    if (pIfList->dwNumberOfItems > 0) {
        GUID guid = pIfList->InterfaceInfo[0].InterfaceGuid;
        WLAN_INTERFACE_STATE state = pIfList->InterfaceInfo[0].isState;
        result.Set("enabled", Napi::Boolean::New(env, state != wlan_interface_state_not_ready));

        if (state == wlan_interface_state_connected) {
            PWLAN_CONNECTION_ATTRIBUTES pConnAttr = nullptr;
            DWORD dwSize = 0;
            WLAN_OPCODE_VALUE_TYPE opCode;
            if (WlanQueryInterface(hClient, &guid, wlan_intf_opcode_current_connection,
                nullptr, &dwSize, reinterpret_cast<PVOID*>(&pConnAttr), &opCode) == ERROR_SUCCESS && pConnAttr) {
                std::wstring ssid(
                    pConnAttr->wlanAssociationAttributes.dot11Ssid.ucSSID,
                    pConnAttr->wlanAssociationAttributes.dot11Ssid.ucSSID +
                    pConnAttr->wlanAssociationAttributes.dot11Ssid.uSSIDLength
                );
                ULONG signal = pConnAttr->wlanAssociationAttributes.wlanSignalQuality;
                result.Set("connected", Napi::Boolean::New(env, true));
                result.Set("ssid", Napi::String::New(env, WStringToUtf8(ssid)));
                result.Set("signalStrength", Napi::Number::New(env, static_cast<double>(signal)));
                WlanFreeMemory(pConnAttr);
            }
        }
    }

    WlanFreeMemory(pIfList);
    WlanCloseHandle(hClient, nullptr);
    return result;
}

Napi::Value SetWifiEnabled(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    bool enabled = info.Length() > 0 && info[0].IsBoolean() && info[0].As<Napi::Boolean>().Value();

    HANDLE hClient = nullptr;
    DWORD dwVer = 0;
    if (WlanOpenHandle(2, nullptr, &dwVer, &hClient) == ERROR_SUCCESS) {
        PWLAN_INTERFACE_INFO_LIST pIfList = nullptr;
        if (WlanEnumInterfaces(hClient, nullptr, &pIfList) == ERROR_SUCCESS && pIfList) {
            for (DWORD i = 0; i < pIfList->dwNumberOfItems; i++) {
                WLAN_PHY_RADIO_STATE radio = {};
                radio.dwPhyIndex = 0;
                radio.dot11SoftwareRadioState = enabled ? dot11_radio_state_on : dot11_radio_state_off;
                WlanSetInterface(hClient, &pIfList->InterfaceInfo[i].InterfaceGuid,
                    wlan_intf_opcode_radio_state, sizeof(radio), &radio, nullptr);
            }
            WlanFreeMemory(pIfList);
        }
        WlanCloseHandle(hClient, nullptr);
    }
    return env.Undefined();
}

// ─── Bluetooth ─────────────────────────────────────────────────────────────

Napi::Value GetBluetoothStatus(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    Napi::Object result = Napi::Object::New(env);

    BLUETOOTH_FIND_RADIO_PARAMS params = { sizeof(params) };
    HANDLE hRadio = nullptr;
    HBLUETOOTH_RADIO_FIND hFind = BluetoothFindFirstRadio(&params, &hRadio);

    result.Set("enabled", Napi::Boolean::New(env, hFind != nullptr));
    Napi::Array devices = Napi::Array::New(env, 0);
    result.Set("devices", devices);

    if (hFind) {
        BLUETOOTH_DEVICE_SEARCH_PARAMS devParams = {};
        devParams.dwSize = sizeof(devParams);
        devParams.fReturnAuthenticated = TRUE;
        devParams.fReturnConnected = TRUE;
        devParams.hRadio = hRadio;

        BLUETOOTH_DEVICE_INFO devInfo = { sizeof(devInfo) };
        HBLUETOOTH_DEVICE_FIND hDevFind = BluetoothFindFirstDevice(&devParams, &devInfo);
        int idx = 0;
        if (hDevFind) {
            do {
                Napi::Object dev = Napi::Object::New(env);
                dev.Set("name", Napi::String::New(env, WStringToUtf8(devInfo.szName)));
                dev.Set("connected", Napi::Boolean::New(env, devInfo.fConnected != FALSE));
                devices.Set(idx++, dev);
            } while (BluetoothFindNextDevice(hDevFind, &devInfo));
            BluetoothFindDeviceClose(hDevFind);
        }

        CloseHandle(hRadio);
        BluetoothFindRadioClose(hFind);
    }

    return result;
}

Napi::Value SetBluetoothEnabled(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    ShellExecuteW(nullptr, L"open", L"ms-settings:bluetooth", nullptr, nullptr, SW_SHOW);
    return env.Undefined();
}

// ─── Night Light via CloudStore Registry ───────────────────────────────────

static const wchar_t* NIGHT_LIGHT_REG_PATH =
    L"Software\\Microsoft\\Windows\\CurrentVersion\\CloudStore\\Store\\DefaultAccount\\Current\\"
    L"default$windows.data.bluelightreduction.bluelightreductionstate\\windows.data.bluelightreduction.bluelightreductionstate";

Napi::Value GetNightLight(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    HKEY hKey = nullptr;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, NIGHT_LIGHT_REG_PATH, 0, KEY_READ, &hKey) != ERROR_SUCCESS) {
        return Napi::Boolean::New(env, false);
    }
    DWORD type = 0, size = 0;
    bool isOn = false;
    if (RegQueryValueExW(hKey, L"Data", nullptr, &type, nullptr, &size) == ERROR_SUCCESS && size >= 25) {
        std::vector<BYTE> data(size);
        if (RegQueryValueExW(hKey, L"Data", nullptr, &type, data.data(), &size) == ERROR_SUCCESS) {
            isOn = (data[23] == 0x10 && data[24] == 0x00);
        }
    }
    RegCloseKey(hKey);
    return Napi::Boolean::New(env, isOn);
}

Napi::Value SetNightLight(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsBoolean()) return env.Undefined();
    bool on = info[0].As<Napi::Boolean>().Value();

    HKEY hKey = nullptr;
    if (RegOpenKeyExW(HKEY_CURRENT_USER, NIGHT_LIGHT_REG_PATH, 0, KEY_READ | KEY_WRITE, &hKey) != ERROR_SUCCESS) {
        return env.Undefined();
    }
    DWORD type = 0, size = 0;
    if (RegQueryValueExW(hKey, L"Data", nullptr, &type, nullptr, &size) == ERROR_SUCCESS && size >= 25) {
        std::vector<BYTE> d(size);
        if (RegQueryValueExW(hKey, L"Data", nullptr, &type, d.data(), &size) == ERROR_SUCCESS) {
            bool isOn = (d[23] == 0x10 && d[24] == 0x00);
            if (on != isOn) {
                std::vector<BYTE> n;
                if (on) {
                    n.resize(d.size() + 2);
                    std::copy(d.begin(), d.begin() + 23, n.begin());
                    n[23] = 0x10;
                    n[24] = 0x00;
                    std::copy(d.begin() + 23, d.end(), n.begin() + 25);
                    n[18] = 0x15;
                } else {
                    n.resize(d.size() - 2);
                    std::copy(d.begin(), d.begin() + 23, n.begin());
                    std::copy(d.begin() + 25, d.end(), n.begin() + 23);
                    n[18] = 0x13;
                }
                for (int i = 10; i <= 14; i++) {
                    if (n[i] < 0xFF) { n[i] = static_cast<BYTE>(n[i] + 1); break; }
                    n[i] = 0;
                }
                RegSetValueExW(hKey, L"Data", 0, REG_BINARY, n.data(), static_cast<DWORD>(n.size()));
            }
        }
    }
    RegCloseKey(hKey);
    return env.Undefined();
}
