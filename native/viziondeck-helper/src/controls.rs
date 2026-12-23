use std::ffi::c_void;
use std::ptr;

use windows_sys::core::GUID;
use windows_sys::Win32::Foundation::S_OK;
use windows_sys::Win32::NetworkManagement::IpHelper::{
    GetAdaptersAddresses, GAA_FLAG_INCLUDE_GATEWAYS, IP_ADAPTER_ADDRESSES_LH,
};
use windows_sys::Win32::NetworkManagement::Ndis::IfOperStatusUp;
use windows_sys::Win32::NetworkManagement::WiFi::{
    wlan_interface_state_connected, wlan_intf_opcode_current_connection,
    wlan_intf_opcode_radio_state, dot11_radio_state_on, WlanCloseHandle, WlanEnumInterfaces,
    WlanFreeMemory, WlanOpenHandle, WlanQueryInterface, WLAN_CONNECTION_ATTRIBUTES,
    WLAN_INTERFACE_INFO_LIST, WLAN_RADIO_STATE,
};
use windows_sys::Win32::Networking::WinSock::AF_UNSPEC;
use windows_sys::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
};
use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    keybd_event, KEYEVENTF_KEYUP, VK_LWIN,
};

const CLSID_MM_DEVICE_ENUMERATOR: GUID = GUID::from_u128(0xbcde0395_e52f_467c_8e3d_c4579291692e);
const IID_IMM_DEVICE_ENUMERATOR: GUID = GUID::from_u128(0xa95664d2_9614_4f35_a746_de8db63617e6);
const IID_IAUDIO_ENDPOINT_VOLUME: GUID = GUID::from_u128(0x5cdf2c82_841e_4546_9722_0cf74078229a);
const E_RENDER: i32 = 0;
const E_MULTIMEDIA: i32 = 1;

pub fn get_battery() -> String {
    let mut sps: SYSTEM_POWER_STATUS = unsafe { std::mem::zeroed() };
    let ok = unsafe { GetSystemPowerStatus(&mut sps) };
    if ok == 0 {
        return "100|True".to_string();
    }
    let pct = if sps.BatteryLifePercent <= 100 {
        sps.BatteryLifePercent as i32
    } else {
        100
    };
    let charging = sps.ACLineStatus == 1 || (sps.BatteryFlag & 8) != 0;
    format!("{}|{}", pct, if charging { "True" } else { "False" })
}

pub fn send_win_combo(vk: u8) {
    unsafe {
        keybd_event(VK_LWIN as u8, 0, 0, 0);
        keybd_event(vk, 0, 0, 0);
        keybd_event(vk, 0, KEYEVENTF_KEYUP, 0);
        keybd_event(VK_LWIN as u8, 0, KEYEVENTF_KEYUP, 0);
    }
}

fn has_physical_ethernet() -> bool {
    const IF_TYPE_ETHERNET_CSMACD: u32 = 6;
    const VIRTUAL_HINTS: &[&str] = &[
        "virtual",
        "vmware",
        "virtualbox",
        "hyper-v",
        "wsl",
        "loopback",
        "bluetooth",
        "tap",
        "tun",
        "vpn",
        "wireguard",
        "tailscale",
        "zerotier",
        "vethernet",
    ];
    let mut buf_len: u32 = 16384;
    let mut buf = vec![0u8; buf_len as usize];
    let mut ret = unsafe {
        GetAdaptersAddresses(
            AF_UNSPEC as u32,
            GAA_FLAG_INCLUDE_GATEWAYS,
            ptr::null_mut(),
            buf.as_mut_ptr().cast(),
            &mut buf_len,
        )
    };
    if ret == 111 {
        // ERROR_BUFFER_OVERFLOW
        buf.resize(buf_len as usize, 0);
        ret = unsafe {
            GetAdaptersAddresses(
                AF_UNSPEC as u32,
                GAA_FLAG_INCLUDE_GATEWAYS,
                ptr::null_mut(),
                buf.as_mut_ptr().cast(),
                &mut buf_len,
            )
        };
    }
    if ret != 0 {
        return false;
    }
    let mut cur = buf.as_ptr() as *const IP_ADAPTER_ADDRESSES_LH;
    unsafe {
        while !cur.is_null() {
            let ad = &*cur;
            if ad.OperStatus == IfOperStatusUp
                && ad.IfType == IF_TYPE_ETHERNET_CSMACD
                && !ad.FirstGatewayAddress.is_null()
            {
                let mut desc = String::new();
                if !ad.Description.is_null() {
                    let mut len = 0usize;
                    while *ad.Description.add(len) != 0 {
                        len += 1;
                    }
                    let slice = std::slice::from_raw_parts(ad.Description, len);
                    desc = String::from_utf16_lossy(slice).to_lowercase();
                }
                if !VIRTUAL_HINTS.iter().any(|h| desc.contains(h)) {
                    return true;
                }
            }
            cur = ad.Next;
        }
    }
    false
}

pub fn get_wifi() -> String {
    let eth = has_physical_ethernet();
    let mut ssid = String::new();
    let mut connected = false;
    let mut enabled = true;

    unsafe {
        let mut neg_ver: u32 = 0;
        let mut client: windows_sys::Win32::Foundation::HANDLE = ptr::null_mut();
        if WlanOpenHandle(2, ptr::null(), &mut neg_ver, &mut client) == 0 && !client.is_null() {
            let mut list_ptr: *mut WLAN_INTERFACE_INFO_LIST = ptr::null_mut();
            if WlanEnumInterfaces(client, ptr::null(), &mut list_ptr) == 0 && !list_ptr.is_null() {
                let list = &*list_ptr;
                if list.dwNumberOfItems > 0 {
                    let iface = &list.InterfaceInfo[0];
                    // Radio state
                    let mut data_size: u32 = 0;
                    let mut data_ptr: *mut c_void = ptr::null_mut();
                    let mut opcode_type = 0;
                    if WlanQueryInterface(
                        client,
                        &iface.InterfaceGuid,
                        wlan_intf_opcode_radio_state,
                        ptr::null(),
                        &mut data_size,
                        &mut data_ptr,
                        &mut opcode_type,
                    ) == 0
                        && !data_ptr.is_null()
                    {
                        let rs = &*(data_ptr as *const WLAN_RADIO_STATE);
                        if rs.dwNumberOfPhys > 0 {
                            enabled = (0..rs.dwNumberOfPhys as usize)
                                .any(|i| rs.PhyRadioState[i].dot11SoftwareRadioState == dot11_radio_state_on
                                    && rs.PhyRadioState[i].dot11HardwareRadioState == dot11_radio_state_on);
                        }
                        WlanFreeMemory(data_ptr);
                    }

                    // Current connection SSID
                    if iface.isState == wlan_interface_state_connected {
                        connected = true;
                        let mut c_size: u32 = 0;
                        let mut c_ptr: *mut c_void = ptr::null_mut();
                        let mut c_type = 0;
                        if WlanQueryInterface(
                            client,
                            &iface.InterfaceGuid,
                            wlan_intf_opcode_current_connection,
                            ptr::null(),
                            &mut c_size,
                            &mut c_ptr,
                            &mut c_type,
                        ) == 0
                            && !c_ptr.is_null()
                        {
                            let conn = &*(c_ptr as *const WLAN_CONNECTION_ATTRIBUTES);
                            let dot = &conn.wlanAssociationAttributes.dot11Ssid;
                            let len = (dot.uSSIDLength as usize).min(dot.ucSSID.len());
                            ssid = String::from_utf8_lossy(&dot.ucSSID[..len]).to_string();
                            WlanFreeMemory(c_ptr);
                        }
                    }
                }
                WlanFreeMemory(list_ptr.cast());
            }
            WlanCloseHandle(client, ptr::null());
        }
    }

    format!(
        "{}|{}|{}|{}",
        ssid,
        if connected { "True" } else { "False" },
        if enabled { "True" } else { "False" },
        if eth { "True" } else { "False" }
    )
}

unsafe fn with_endpoint_volume<F, R>(f: F) -> Option<R>
where
    F: FnOnce(*mut c_void) -> Option<R>,
{
    let hr_init = CoInitializeEx(ptr::null(), COINIT_MULTITHREADED as u32);
    let need_uninit = hr_init == S_OK || hr_init == 1; // S_OK or S_FALSE

    let res = (|| -> Option<R> {
        let mut enumerator: *mut c_void = ptr::null_mut();
        let hr = CoCreateInstance(
            &CLSID_MM_DEVICE_ENUMERATOR,
            ptr::null_mut(),
            CLSCTX_ALL,
            &IID_IMM_DEVICE_ENUMERATOR,
            &mut enumerator,
        );
        if hr != 0 || enumerator.is_null() {
            return None;
        }

        // IMMDeviceEnumerator vtable:
        // 0: QI, 1: AddRef, 2: Release, 3: EnumAudioEndpoints, 4: GetDefaultAudioEndpoint
        type ReleaseFn = unsafe extern "system" fn(*mut c_void) -> u32;
        type GetDefaultFn =
            unsafe extern "system" fn(*mut c_void, i32, i32, *mut *mut c_void) -> i32;
        let enum_vtbl = *(enumerator as *mut *const *const c_void);
        let get_default: GetDefaultFn = std::mem::transmute(*enum_vtbl.add(4));
        let enum_release: ReleaseFn = std::mem::transmute(*enum_vtbl.add(2));

        let mut device: *mut c_void = ptr::null_mut();
        let hr = get_default(enumerator, E_RENDER, E_MULTIMEDIA, &mut device);
        enum_release(enumerator);
        if hr != 0 || device.is_null() {
            return None;
        }

        // IMMDevice vtable:
        // 0: QI, 1: AddRef, 2: Release, 3: Activate
        type ActivateFn = unsafe extern "system" fn(
            *mut c_void,
            *const GUID,
            u32,
            *mut c_void,
            *mut *mut c_void,
        ) -> i32;
        let dev_vtbl = *(device as *mut *const *const c_void);
        let activate: ActivateFn = std::mem::transmute(*dev_vtbl.add(3));
        let dev_release: ReleaseFn = std::mem::transmute(*dev_vtbl.add(2));

        let mut aev: *mut c_void = ptr::null_mut();
        let hr = activate(device, &IID_IAUDIO_ENDPOINT_VOLUME, CLSCTX_ALL, ptr::null_mut(), &mut aev);
        dev_release(device);
        if hr != 0 || aev.is_null() {
            return None;
        }

        let out = f(aev);

        let aev_vtbl = *(aev as *mut *const *const c_void);
        let aev_release: ReleaseFn = std::mem::transmute(*aev_vtbl.add(2));
        aev_release(aev);
        out
    })();

    if need_uninit {
        CoUninitialize();
    }
    res
}

pub fn get_volume() -> i32 {
    // IAudioEndpointVolume::GetMasterVolumeLevelScalar is vtable slot 9
    unsafe {
        with_endpoint_volume(|aev| {
            type GetScalarFn = unsafe extern "system" fn(*mut c_void, *mut f32) -> i32;
            let vtbl = *(aev as *mut *const *const c_void);
            let get_scalar: GetScalarFn = std::mem::transmute(*vtbl.add(9));
            let mut level: f32 = 0.0;
            if get_scalar(aev, &mut level) == 0 {
                Some((level * 100.0).round().clamp(0.0, 100.0) as i32)
            } else {
                None
            }
        })
        .unwrap_or(50)
    }
}

pub fn set_volume(pct: i32) {
    let scalar = (pct.clamp(0, 100) as f32) / 100.0;
    let mute = if pct <= 0 { 1i32 } else { 0i32 };
    // IAudioEndpointVolume::SetMasterVolumeLevelScalar is slot 7, SetMute is slot 14
    unsafe {
        with_endpoint_volume(|aev| {
            type SetScalarFn = unsafe extern "system" fn(*mut c_void, f32, *const GUID) -> i32;
            type SetMuteFn = unsafe extern "system" fn(*mut c_void, i32, *const GUID) -> i32;
            let vtbl = *(aev as *mut *const *const c_void);
            let set_scalar: SetScalarFn = std::mem::transmute(*vtbl.add(7));
            let set_mute: SetMuteFn = std::mem::transmute(*vtbl.add(14));
            let _ = set_scalar(aev, scalar, ptr::null());
            let _ = set_mute(aev, mute, ptr::null());
            Some(())
        });
    }
}
