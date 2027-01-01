use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::io::{self, BufRead, Write};
use std::mem::size_of;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

mod controls;
mod exporter;
mod mf_player;
mod recorder;
mod wallpaper;
mod winrt;

use windows_sys::Win32::Foundation::{CloseHandle, HWND, LPARAM, WPARAM};
use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows_sys::Win32::Graphics::Gdi::{
    CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO,
    BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
};
use windows_sys::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, SetProcessWorkingSetSize, PROCESS_QUERY_LIMITED_INFORMATION,
    PROCESS_SET_QUOTA,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, FindWindowExW, FindWindowW, GetClassLongPtrW, GetClassNameW, GetForegroundWindow,
    GetIconInfo, GetWindow, GetWindowLongW, GetWindowTextLengthW, GetWindowTextW,
    GetWindowThreadProcessId, IsIconic, IsWindowVisible, SendMessageTimeoutW,
    SetLayeredWindowAttributes, SetWindowLongW, SetWindowPos, ShowWindow, GCLP_HICON,
    GCLP_HICONSM, GWL_EXSTYLE, GW_OWNER, HICON, ICONINFO, ICON_BIG, ICON_SMALL, ICON_SMALL2,
    LWA_ALPHA, SMTO_ABORTIFHUNG, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SW_HIDE, SW_SHOW,
    WM_GETICON, WS_EX_APPWINDOW, WS_EX_LAYERED, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
};

#[derive(Serialize)]
struct AppEntry {
    pid: u32,
    hwnd: isize,
    title: String,
    exe: String,
    icon: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    aumid: String,
}

const PKEY_APP_USER_MODEL_ID: windows::Win32::UI::Shell::PropertiesSystem::PROPERTYKEY =
    windows::Win32::UI::Shell::PropertiesSystem::PROPERTYKEY {
        fmtid: windows::core::GUID::from_u128(0x9f4c2855_9f79_4b39_a8d0_e1d42de1d5f3),
        pid: 5,
    };

fn get_window_aumid(hwnd: HWND) -> String {
    use windows::Win32::UI::Shell::PropertiesSystem::{
        IPropertyStore, SHGetPropertyStoreForWindow,
    };
    unsafe {
        let store: IPropertyStore = match SHGetPropertyStoreForWindow(
            windows::Win32::Foundation::HWND(hwnd as _),
        ) {
            Ok(s) => s,
            Err(_) => return String::new(),
        };
        match store.GetValue(&PKEY_APP_USER_MODEL_ID) {
            Ok(pv) => pv.to_string().trim().to_string(),
            Err(_) => String::new(),
        }
    }
}

const SKIP_PROCS: &[&str] = &[
    "applicationframehost",
    "textinputhost",
    "searchhost",
    "shellexperiencehost",
    "startmenuexperiencehost",
    "lockapp",
    "logonui",
    "screenclippinghost",
    "video.ui",
    "msedgewebview2",
];

fn to_wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn get_class_name(hwnd: HWND) -> String {
    let mut buf = [0u16; 128];
    let len = unsafe { GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
    if len <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..len as usize])
}

fn get_window_title(hwnd: HWND) -> String {
    let len = unsafe { GetWindowTextLengthW(hwnd) };
    if len <= 0 {
        return String::new();
    }
    let mut buf = vec![0u16; (len as usize) + 1];
    let got = unsafe { GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
    if got <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..got as usize])
}

fn is_cloaked(hwnd: HWND) -> bool {
    let mut cloaked: i32 = 0;
    let hr = unsafe {
        DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED as u32,
            (&mut cloaked as *mut i32).cast(),
            size_of::<i32>() as u32,
        )
    };
    hr == 0 && cloaked != 0
}

fn get_window_pid(hwnd: HWND) -> u32 {
    let mut pid: u32 = 0;
    unsafe {
        GetWindowThreadProcessId(hwnd, &mut pid);
    }
    pid
}

fn query_process_exe(pid: u32) -> Option<(String, String)> {
    if pid == 0 {
        return None;
    }
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut buf = vec![0u16; 1024];
        let mut size = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut size);
        CloseHandle(handle);
        if ok == 0 || size == 0 {
            return None;
        }
        let exe_path = String::from_utf16_lossy(&buf[..size as usize]);
        let stem = Path::new(&exe_path)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();
        if stem.is_empty() {
            None
        } else {
            Some((stem, exe_path))
        }
    }
}

fn guard_tray_window(hwnd: HWND) {
    if hwnd.is_null() {
        return;
    }
    unsafe {
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        let want = (WS_EX_LAYERED | WS_EX_TRANSPARENT) as u32;
        if (ex & want) != want {
            SetWindowLongW(hwnd, GWL_EXSTYLE, (ex | want) as i32);
            SetLayeredWindowAttributes(hwnd, 0, 0, LWA_ALPHA);
        }
        if IsWindowVisible(hwnd) != 0 {
            SetLayeredWindowAttributes(hwnd, 0, 0, LWA_ALPHA);
            ShowWindow(hwnd, SW_HIDE);
            SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                0,
                9999,
                0,
                0,
                SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE,
            );
        }
    }
}

fn guard_all_trays() {
    let primary = to_wide("Shell_TrayWnd");
    let secondary = to_wide("Shell_SecondaryTrayWnd");
    unsafe {
        guard_tray_window(FindWindowW(primary.as_ptr(), std::ptr::null()));
        let mut h = FindWindowW(secondary.as_ptr(), std::ptr::null());
        while !h.is_null() {
            guard_tray_window(h);
            h = FindWindowExW(
                std::ptr::null_mut(),
                h,
                secondary.as_ptr(),
                std::ptr::null(),
            );
        }
    }
}

fn restore_tray_window(hwnd: HWND) {
    if hwnd.is_null() {
        return;
    }
    unsafe {
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        SetWindowLongW(hwnd, GWL_EXSTYLE, (ex & !(WS_EX_TRANSPARENT as u32)) as i32);
        SetLayeredWindowAttributes(hwnd, 0, 255, LWA_ALPHA);
        ShowWindow(hwnd, SW_SHOW);
    }
}

fn restore_all_trays() {
    let primary = to_wide("Shell_TrayWnd");
    let secondary = to_wide("Shell_SecondaryTrayWnd");
    unsafe {
        restore_tray_window(FindWindowW(primary.as_ptr(), std::ptr::null()));
        let mut h = FindWindowW(secondary.as_ptr(), std::ptr::null());
        while !h.is_null() {
            restore_tray_window(h);
            h = FindWindowExW(
                std::ptr::null_mut(),
                h,
                secondary.as_ptr(),
                std::ptr::null(),
            );
        }
    }
}

struct ExtCheckCtx {
    self_pid: u32,
    found: bool,
}

unsafe extern "system" fn enum_has_visible_ext(hwnd: HWND, lparam: LPARAM) -> i32 {
    let ctx = &mut *(lparam as *mut ExtCheckCtx);
    if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
        return 1;
    }
    if GetWindowTextLengthW(hwnd) == 0 {
        return 1;
    }
    let c = get_class_name(hwnd);
    if matches!(
        c.as_str(),
        "Progman"
            | "WorkerW"
            | "Shell_TrayWnd"
            | "Shell_SecondaryTrayWnd"
            | "Windows.UI.Core.CoreWindow"
    ) {
        return 1;
    }
    if c != "CabinetWClass" && c != "ExploreWClass" {
        if !GetWindow(hwnd, GW_OWNER).is_null() {
            return 1;
        }
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        if (ex & WS_EX_TOOLWINDOW) != 0 && (ex & WS_EX_APPWINDOW) == 0 {
            return 1;
        }
    }
    if is_cloaked(hwnd) {
        return 1;
    }
    let pid = get_window_pid(hwnd);
    if pid != 0 && pid != ctx.self_pid {
        ctx.found = true;
        return 0;
    }
    1
}

fn has_visible_external_app(self_pid: u32) -> bool {
    let mut ctx = ExtCheckCtx {
        self_pid,
        found: false,
    };
    unsafe {
        EnumWindows(
            Some(enum_has_visible_ext),
            (&mut ctx as *mut ExtCheckCtx) as LPARAM,
        );
    }
    ctx.found
}

unsafe extern "system" fn enum_list_windows(hwnd: HWND, lparam: LPARAM) -> i32 {
    let out = &mut *(lparam as *mut Vec<(u32, HWND)>);
    if IsWindowVisible(hwnd) == 0 {
        return 1;
    }
    if GetWindowTextLengthW(hwnd) == 0 {
        return 1;
    }
    let c = get_class_name(hwnd);
    if matches!(
        c.as_str(),
        "Progman"
            | "WorkerW"
            | "Shell_TrayWnd"
            | "Shell_SecondaryTrayWnd"
            | "Windows.UI.Core.CoreWindow"
    ) {
        return 1;
    }
    if c != "CabinetWClass" && c != "ExploreWClass" {
        if !GetWindow(hwnd, GW_OWNER).is_null() {
            return 1;
        }
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        if (ex & WS_EX_TOOLWINDOW) != 0 && (ex & WS_EX_APPWINDOW) == 0 {
            return 1;
        }
        if is_cloaked(hwnd) {
            return 1;
        }
    }
    let pid = get_window_pid(hwnd);
    out.push((pid, hwnd));
    1
}

fn list_windows() -> Vec<(u32, HWND)> {
    let mut out = Vec::new();
    unsafe {
        EnumWindows(
            Some(enum_list_windows),
            (&mut out as *mut Vec<(u32, HWND)>) as LPARAM,
        );
    }
    out
}

fn send_get_icon(hwnd: HWND, kind: usize) -> HICON {
    let mut result: usize = 0;
    let ok = unsafe {
        SendMessageTimeoutW(
            hwnd,
            WM_GETICON,
            kind as WPARAM,
            0,
            SMTO_ABORTIFHUNG,
            100,
            &mut result,
        )
    };
    if ok != 0 && result != 0 {
        result as HICON
    } else {
        std::ptr::null_mut()
    }
}

fn icon_to_png_base64(hwnd: HWND) -> String {
    let mut hicon = send_get_icon(hwnd, ICON_BIG as usize);
    if hicon.is_null() {
        hicon = send_get_icon(hwnd, ICON_SMALL2 as usize);
    }
    if hicon.is_null() {
        hicon = send_get_icon(hwnd, ICON_SMALL as usize);
    }
    if hicon.is_null() {
        let p = unsafe { GetClassLongPtrW(hwnd, GCLP_HICON) };
        if p != 0 {
            hicon = p as HICON;
        }
    }
    if hicon.is_null() {
        let p = unsafe { GetClassLongPtrW(hwnd, GCLP_HICONSM) };
        if p != 0 {
            hicon = p as HICON;
        }
    }
    if hicon.is_null() {
        return String::new();
    }

    unsafe {
        let mut info: ICONINFO = std::mem::zeroed();
        if GetIconInfo(hicon, &mut info) == 0 {
            return String::new();
        }
        let result = (|| -> Option<String> {
            let color_bm = if !info.hbmColor.is_null() {
                info.hbmColor
            } else {
                info.hbmMask
            };
            if color_bm.is_null() {
                return None;
            }
            let mut bm: BITMAP = std::mem::zeroed();
            if GetObjectW(
                color_bm as _,
                size_of::<BITMAP>() as i32,
                (&mut bm as *mut BITMAP).cast(),
            ) == 0
            {
                return None;
            }
            let width = bm.bmWidth;
            let mut height = bm.bmHeight;
            if info.hbmColor.is_null() {
                height /= 2;
            }
            if width <= 0 || height <= 0 || width > 512 || height > 512 {
                return None;
            }

            let dc = CreateCompatibleDC(std::ptr::null_mut());
            if dc.is_null() {
                return None;
            }

            let mut bi: BITMAPINFO = std::mem::zeroed();
            bi.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
            bi.bmiHeader.biWidth = width;
            bi.bmiHeader.biHeight = -height; // top-down
            bi.bmiHeader.biPlanes = 1;
            bi.bmiHeader.biBitCount = 32;
            bi.bmiHeader.biCompression = BI_RGB;

            let mut bgra = vec![0u8; (width as usize) * (height as usize) * 4];
            let lines = GetDIBits(
                dc,
                color_bm,
                0,
                height as u32,
                bgra.as_mut_ptr().cast(),
                &mut bi,
                DIB_RGB_COLORS,
            );
            DeleteDC(dc);
            if lines == 0 {
                return None;
            }

            let mut has_alpha = false;
            let mut has_rgb = false;
            for px in bgra.chunks_exact(4) {
                if px[3] != 0 {
                    has_alpha = true;
                }
                if px[0] != 0 || px[1] != 0 || px[2] != 0 {
                    has_rgb = true;
                }
                if has_alpha && has_rgb {
                    break;
                }
            }
            if !has_alpha && !has_rgb {
                return None;
            }
            let mut rgba = vec![0u8; bgra.len()];
            for (dst, src) in rgba.chunks_exact_mut(4).zip(bgra.chunks_exact(4)) {
                dst[0] = src[2];
                dst[1] = src[1];
                dst[2] = src[0];
                dst[3] = if has_alpha { src[3] } else { 255 };
            }

            let mut png_bytes = Vec::new();
            {
                let mut encoder =
                    png::Encoder::new(&mut png_bytes, width as u32, height as u32);
                encoder.set_color(png::ColorType::Rgba);
                encoder.set_depth(png::BitDepth::Eight);
                let mut writer = encoder.write_header().ok()?;
                writer.write_image_data(&rgba).ok()?;
            }
            Some(B64.encode(&png_bytes))
        })();

        if !info.hbmColor.is_null() {
            DeleteObject(info.hbmColor as _);
        }
        if !info.hbmMask.is_null() {
            DeleteObject(info.hbmMask as _);
        }
        result.unwrap_or_default()
    }
}

fn parse_self_pid() -> u32 {
    let args: Vec<String> = std::env::args().collect();
    let mut i = 1;
    while i < args.len() {
        if args[i] == "--self-pid" && i + 1 < args.len() {
            return args[i + 1].parse::<u32>().unwrap_or(0);
        }
        i += 1;
    }
    0
}

fn has_flag(flag: &str) -> bool {
    std::env::args().any(|a| a == flag)
}

fn trim_process_working_set(pid: u32) {
    if pid == 0 {
        return;
    }
    unsafe {
        let h = OpenProcess(PROCESS_SET_QUOTA | PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if !h.is_null() {
            let _ = windows::Win32::System::ProcessStatus::K32EmptyWorkingSet(
                windows::Win32::Foundation::HANDLE(h as _),
            );
            let _ = SetProcessWorkingSetSize(h, usize::MAX, usize::MAX);
            CloseHandle(h);
        }
    }
}

fn enable_dpi_awareness() {
    // Enable Per-Monitor DPI Awareness V2 dynamically so 125%/150% laptops report exact physical pixels
    extern "system" {
        fn SetProcessDpiAwarenessContext(value: isize) -> i32;
    }
    const DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2: isize = -4;
    unsafe {
        let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    }
}

fn main() {
    enable_dpi_awareness();
    let self_pid = parse_self_pid();
    let with_winrt = has_flag("--with-winrt");
    let running = Arc::new(AtomicBool::new(true));
    let running_stdin = Arc::clone(&running);
    // Bitmask: bit 0 = watch enabled, bit 1 = pause fullscreen, bit 2 = pause maximized, bit 3 = pause battery
    let wp_flags = Arc::new(AtomicU8::new(0));
    let wp_flags_stdin = Arc::clone(&wp_flags);
    let stdout = Arc::new(Mutex::new(io::stdout()));
    let stdout_stdin = Arc::clone(&stdout);

    if with_winrt {
        winrt::spawn_winrt_watcher(Arc::clone(&running), Arc::clone(&stdout));
    }

    // Watch stdin for commands or EOF (Electron exit)
    thread::spawn(move || {
        let stdin = io::stdin();
        for line in stdin.lock().lines() {
            match line {
                Ok(cmd) => {
                    let t = cmd.trim();
                    if t == "quit" {
                        mf_player::send(mf_player::MfCmd::Stop);
                        running_stdin.store(false, Ordering::SeqCst);
                        break;
                    } else if t == "restore-taskbar" {
                        restore_all_trays();
                    } else if let Some(pids_str) = t.strip_prefix("TRIM:") {
                        for part in pids_str.split(',') {
                            if let Ok(pid) = part.trim().parse::<u32>() {
                                trim_process_working_set(pid);
                            }
                        }
                    } else if t == "WP_STOP" {
                        mf_player::send(mf_player::MfCmd::Stop);
                    } else if let Some(rest) = t.strip_prefix("WP_MUTE:") {
                        mf_player::send(mf_player::MfCmd::SetMuted(rest.trim() == "1"));
                    } else if let Some(rest) = t.strip_prefix("WP_SPEED:") {
                        if let Ok(s) = rest.trim().parse::<f64>() {
                            mf_player::send(mf_player::MfCmd::SetSpeed(s));
                        }
                    } else if let Some(rest) = t.strip_prefix("WP_PLAY:") {
                        // Format: WP_PLAY:<0|1>:<speed>:<path>
                        let parts: Vec<&str> = rest.splitn(3, ':').collect();
                        if parts.len() == 3 {
                            let muted = parts[0] == "1";
                            let speed = parts[1].parse::<f64>().unwrap_or(1.0);
                            let path = parts[2].to_string();
                            mf_player::send(mf_player::MfCmd::Play { path, muted, speed });
                        }
                    } else if let Some(rest) = t.strip_prefix("VOL:") {
                        if let Ok(pct) = rest.parse::<i32>() {
                            controls::set_volume(pct);
                        }
                    } else if t == "WINA:1" || t == "WINA" {
                        controls::send_win_combo(0x41);
                    } else if t == "WINN:1" || t == "WINN" {
                        controls::send_win_combo(0x4E);
                    } else if let Some(rest) = t.strip_prefix("WP_WATCH:") {
                        let parts: Vec<&str> = rest.split(':').collect();
                        if parts.len() >= 4 {
                            let mut bits = 0u8;
                            if parts[0] == "1" { bits |= 1; }
                            if parts[1] == "1" { bits |= 2; }
                            if parts[2] == "1" { bits |= 4; }
                            if parts[3] == "1" { bits |= 8; }
                            wp_flags_stdin.store(bits, Ordering::SeqCst);
                        }
                    } else if let Some(q) = t.strip_prefix("Q:") {
                        if let Some((qid, qop)) = q.split_once(':') {
                            let res = if let Some(hwnd_s) = qop.strip_prefix("WP_EMBED:") {
                                match hwnd_s.trim().parse::<isize>() {
                                    Ok(h) => Some(wallpaper::embed_wallpaper(h)),
                                    Err(_) => Some("err:bad_hwnd".to_string()),
                                }
                            } else if let Some(wp_path) = qop.strip_prefix("WP_SET:") {
                                Some(wallpaper::set_static_wallpaper(wp_path))
                            } else if let Some(rec_json) = qop.strip_prefix("REC_START:") {
                                Some(recorder::start(rec_json))
                            } else if qop == "REC_PAUSE" {
                                Some(recorder::pause_toggle())
                            } else if qop == "REC_STOP" {
                                Some(recorder::stop())
                            } else if let Some(exp_json) = qop.strip_prefix("REC_EXPORT:") {
                                let exp_owned = exp_json.to_string();
                                let qid_owned = qid.to_string();
                                let out_arc = Arc::clone(&stdout_stdin);
                                thread::spawn(move || {
                                    let res = exporter::export_mp4(&exp_owned, &out_arc);
                                    if let Ok(mut out) = out_arc.lock() {
                                        let _ = writeln!(out, "R:{qid_owned}:{res}");
                                        let _ = out.flush();
                                    }
                                });
                                None
                            } else {
                                match qop {
                                    "BAT" => Some(controls::get_battery()),
                                    "WIFI" => Some(controls::get_wifi()),
                                    "VOL" => Some(controls::get_volume().to_string()),
                                    _ => None,
                                }
                            };
                            if let Some(val) = res {
                                if let Ok(mut out) = stdout_stdin.lock() {
                                    let _ = writeln!(out, "R:{qid}:{val}");
                                    let _ = out.flush();
                                }
                            }
                        }
                    }
                }
                Err(_) => break,
            }
        }
        running_stdin.store(false, Ordering::SeqCst);
    });

    let mut last_fg: &'static str = "";
    let mut last_wp_pause: Option<&'static str> = None;
    let mut wp_was_watching = false;
    let mut last_fg_hwnd: isize = 0;
    let mut last_sig = String::from("__INIT__");
    let mut proc_cache: HashMap<u32, (String, String)> = HashMap::new();
    let mut icon_cache: HashMap<String, String> = HashMap::new();
    let mut aumid_cache: HashMap<isize, String> = HashMap::new();
    let mut tick: u64 = 0;

    while running.load(Ordering::SeqCst) {
        guard_all_trays();

        let hf = unsafe { GetForegroundWindow() };
        let mut wpid: u32 = 0;
        let mut fg_state: &'static str = "D";
        if !hf.is_null() {
            wpid = get_window_pid(hf);
            if wpid != self_pid {
                let cls = get_class_name(hf);
                if !matches!(
                    cls.as_str(),
                    "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
                ) {
                    fg_state = "A";
                }
            } else if has_visible_external_app(self_pid) {
                fg_state = "A";
            }
        }

        if fg_state != last_fg {
            last_fg = fg_state;
            if let Ok(mut out) = stdout.lock() {
                let _ = writeln!(out, "FG:{fg_state}");
                let _ = out.flush();
            }
        }

        if !hf.is_null() && wpid != self_pid {
            let hv = hf as isize;
            if hv != last_fg_hwnd {
                last_fg_hwnd = hv;
                if let Ok(mut out) = stdout.lock() {
                    let _ = writeln!(out, "FGHWND:{hv}");
                    let _ = out.flush();
                }
            }
        }

        if tick % 8 == 0 {
            if proc_cache.len() > 250 {
                proc_cache.clear();
            }
            if icon_cache.len() > 300 {
                icon_cache.clear();
            }
            if aumid_cache.len() > 250 {
                aumid_cache.clear();
            }

            let mut seen = HashSet::new();
            let mut entries = Vec::new();
            let mut sig_parts = Vec::new();

            for (pid, hwnd) in list_windows() {
                let info = if let Some(cached) = proc_cache.get(&pid) {
                    cached.clone()
                } else if let Some(found) = query_process_exe(pid) {
                    proc_cache.insert(pid, found.clone());
                    found
                } else {
                    continue;
                };
                let (pname, exe_raw) = info;
                let lower = pname.to_lowercase();
                if SKIP_PROCS.iter().any(|s| *s == lower) {
                    continue;
                }
                if lower.contains("electron") || lower.contains("viziondeck") {
                    continue;
                }
                let title = get_window_title(hwnd);
                if title.is_empty() {
                    continue;
                }
                let exe = if exe_raw.is_empty() { pname } else { exe_raw };
                let hv = hwnd as isize;
                let aumid = if let Some(cached) = aumid_cache.get(&hv) {
                    cached.clone()
                } else {
                    let found = get_window_aumid(hwnd);
                    aumid_cache.insert(hv, found.clone());
                    found
                };
                let k = if !aumid.is_empty() {
                    format!("aumid:{}", aumid.to_lowercase())
                } else {
                    exe.to_lowercase()
                };
                if !seen.insert(k.clone()) {
                    continue;
                }
                let title_b64 = B64.encode(title.as_bytes());
                let exe_b64 = B64.encode(exe.as_bytes());
                let aumid_b64 = if aumid.is_empty() {
                    String::new()
                } else {
                    B64.encode(aumid.as_bytes())
                };
                sig_parts.push(format!("{hv}|{title_b64}|{aumid_b64}"));

                let icon_b64 = if let Some(ic) = icon_cache.get(&k) {
                    ic.clone()
                } else {
                    let ic = icon_to_png_base64(hwnd);
                    if !ic.is_empty() {
                        icon_cache.insert(k, ic.clone());
                    }
                    ic
                };

                entries.push(AppEntry {
                    pid,
                    hwnd: hv,
                    title: title_b64,
                    exe: exe_b64,
                    icon: icon_b64,
                    aumid: aumid_b64,
                });
            }

            let sig = sig_parts.join(";");
            if sig != last_sig {
                last_sig = sig;
                if let Ok(json) = serde_json::to_string(&entries) {
                    if let Ok(mut out) = stdout.lock() {
                        let _ = writeln!(out, "APPS:{json}");
                        let _ = out.flush();
                    }
                }
            }
        }

        let flags = wp_flags.load(Ordering::SeqCst);
        if (flags & 1) != 0 {
            if (tick % 3) == 0 || !wp_was_watching {
                wp_was_watching = true;
                let reason = wallpaper::check_pause_reason(
                    self_pid,
                    (flags & 2) != 0,
                    (flags & 4) != 0,
                    (flags & 8) != 0,
                );
                if reason != last_wp_pause {
                    last_wp_pause = reason;
                    mf_player::send(mf_player::MfCmd::SetPaused(reason.is_some()));
                    if let Ok(mut out) = stdout.lock() {
                        match reason {
                            Some(r) => { let _ = writeln!(out, "WP:PAUSE:{r}"); }
                            None => { let _ = writeln!(out, "WP:RESUME"); }
                        }
                        let _ = out.flush();
                    }
                }
            }
        } else if wp_was_watching {
            wp_was_watching = false;
            last_wp_pause = None;
        }

        tick = tick.wrapping_add(1);
        thread::sleep(Duration::from_millis(180));
    }
}
