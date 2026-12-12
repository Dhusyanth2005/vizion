#define WIN32_LEAN_AND_MEAN
#define UNICODE
#define _UNICODE
#include <windows.h>
#include <mmdeviceapi.h>
#include <endpointvolume.h>
#include <physicalmonitorenumerationapi.h>
#include <highlevelmonitorconfigurationapi.h>
#include <wlanapi.h>
#include <bluetoothapis.h>
#include <powrprof.h>
#include <string>
#include <vector>
#include <napi.h>
#include "system_controls.h"
#include "utils.h"

#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "Dxva2.lib")
#pragma comment(lib, "Wlanapi.lib")
#pragma comment(lib, "Bthprops.lib")
#pragma comment(lib, "PowrProf.lib")

// ─── Volume via Core Audio (WASAPI) ────────────────────────────────────────

static IAudioEndpointVolume* GetAudioEndpoint() {
    CoInitialize(nullptr);
    IMMDeviceEnumerator* pEnum = nullptr;
    CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL,
        __uuidof(IMMDeviceEnumerator), (void**)&pEnum);
    if (!pEnum) return nullptr;

    IMMDevice* pDevice = nullptr;
    pEnum->GetDefaultAudioEndpoint(eRender, eConsole, &pDevice);
    pEnum->Release();
    if (!pDevice) return nullptr;

    IAudioEndpointVolume* pVolume = nullptr;
    pDevice->Activate(__uuidof(IAudioEndpointVolume), CLSCTX_ALL, nullptr, (void**)&pVolume);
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
    return Napi::Number::New(env, (double)(level * 100.0f));
}

Napi::Value SetVolume(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsNumber()) return env.Undefined();

    float level = (float)info[0].As<Napi::Number>().DoubleValue() / 100.0f;
    if (level < 0.0f) level = 0.0f;
    if (level > 1.0f) level = 1.0f;

    IAudioEndpointVolume* pVolume = GetAudioEndpoint();
    if (pVolume) {
        pVolume->SetMasterVolumeLevelScalar(level, nullptr);
        pVolume->Release();
    }
    return env.Undefined();
}

// ─── Monitor Brightness via DXVA2 ──────────────────────────────────────────

Napi::Value GetBrightness(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    HMONITOR hMonitor = MonitorFromPoint({ 0, 0 }, MONITOR_DEFAULTTOPRIMARY);

    DWORD numPhysical = 0;
    if (!GetNumberOfPhysicalMonitorsFromHMONITOR(hMonitor, &numPhysical) || numPhysical == 0)
        return Napi::Number::New(env, 80);

    std::vector<PHYSICAL_MONITOR> monitors(numPhysical);
    GetPhysicalMonitorsFromHMONITOR(hMonitor, numPhysical, monitors.data());

    DWORD minBrightness = 0, currentBrightness = 0, maxBrightness = 100;
    GetMonitorBrightness(monitors[0].hPhysicalMonitor, &minBrightness, &currentBrightness, &maxBrightness);

    DestroyPhysicalMonitors(numPhysical, monitors.data());

    double normalized = maxBrightness > 0
        ? (double)(currentBrightness - minBrightness) / (maxBrightness - minBrightness) * 100.0
        : 80.0;

    return Napi::Number::New(env, normalized);
}

Napi::Value SetBrightness(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    if (info.Length() < 1 || !info[0].IsNumber()) return env.Undefined();

    double level = info[0].As<Napi::Number>().DoubleValue();
    if (level < 0) level = 0;
    if (level > 100) level = 100;

    HMONITOR hMonitor = MonitorFromPoint({ 0, 0 }, MONITOR_DEFAULTTOPRIMARY);
    DWORD numPhysical = 0;
    if (!GetNumberOfPhysicalMonitorsFromHMONITOR(hMonitor, &numPhysical) || numPhysical == 0)
        return env.Undefined();

    std::vector<PHYSICAL_MONITOR> monitors(numPhysical);
    GetPhysicalMonitorsFromHMONITOR(hMonitor, numPhysical, monitors.data());

    DWORD minB = 0, curB = 0, maxB = 100;
    GetMonitorBrightness(monitors[0].hPhysicalMonitor, &minB, &curB, &maxB);
    DWORD newLevel = (DWORD)(minB + (level / 100.0) * (maxB - minB));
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
    result.Set("percentage", Napi::Number::New(env, (double)status.BatteryLifePercent));
    result.Set("isCharging", Napi::Boolean::New(env, status.ACLineStatus == 1));
    result.Set("timeRemaining", Napi::Number::New(env, (double)status.BatteryLifeTime));
    return result;
}

// ─── Wi-Fi via WlanApi ─────────────────────────────────────────────────────

Napi::Value GetWifiStatus(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();
    Napi::Object result = Napi::Object::New(env);
    result.Set("connected", Napi::Boolean::New(env, false));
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
                nullptr, &dwSize, (PVOID*)&pConnAttr, &opCode) == ERROR_SUCCESS) {
                std::wstring ssid(
                    pConnAttr->wlanAssociationAttributes.dot11Ssid.ucSSID,
                    pConnAttr->wlanAssociationAttributes.dot11Ssid.ucSSID +
                    pConnAttr->wlanAssociationAttributes.dot11Ssid.uSSIDLength
                );
                ULONG signal = pConnAttr->wlanAssociationAttributes.wlanSignalQuality;
                result.Set("connected", Napi::Boolean::New(env, true));
                result.Set("ssid", Napi::String::New(env, WStringToUtf8(ssid)));
                result.Set("signalStrength", Napi::Number::New(env, (double)signal));
                WlanFreeMemory(pConnAttr);
            }
        }
    }

    WlanFreeMemory(pIfList);
    WlanCloseHandle(hClient, nullptr);
    return result;
}

Napi::Value SetWifiEnabled(const Napi::CallbackInfo& info) {
    // Wi-Fi toggling via netsh (requires admin or appropriate permissions)
    Napi::Env env = info.Env();
    bool enabled = info.Length() > 0 && info[0].IsBoolean() && info[0].As<Napi::Boolean>().Value();
    std::wstring cmd = enabled
        ? L"netsh interface set interface \"Wi-Fi\" enabled"
        : L"netsh interface set interface \"Wi-Fi\" disabled";
    _wsystem(cmd.c_str());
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
                dev.Set("connected", Napi::Boolean::New(env, devInfo.fConnected));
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
    // Note: Enabling/disabling Bluetooth adapter from code requires Device Manager access
    // For now, open Bluetooth settings as a graceful fallback
    ShellExecuteW(nullptr, L"open", L"ms-settings:bluetooth", nullptr, nullptr, SW_SHOW);
    return env.Undefined();
}
