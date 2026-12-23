use std::mem::size_of;
use std::ptr;

use windows_sys::Win32::Foundation::{HWND, LPARAM, RECT, WPARAM};
use windows_sys::Win32::Graphics::Dwm::{
    DwmGetWindowAttribute, DwmSetWindowAttribute, DWMWA_CLOAKED,
};
use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, FindWindowExW, FindWindowW, GetClassNameW, GetSystemMetrics, GetWindow,
    GetWindowLongW, GetWindowRect, GetWindowTextLengthW, GetWindowThreadProcessId, IsIconic,
    IsWindowVisible, IsZoomed, SendMessageTimeoutW, SetParent, SetWindowLongW, SetWindowPos,
    SystemParametersInfoW, GWL_EXSTYLE, GWL_STYLE, GW_OWNER, SMTO_ABORTIFHUNG, SM_CXSCREEN,
    SM_CYSCREEN, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_SETDESKWALLPAPER, SWP_FRAMECHANGED,
    SWP_NOACTIVATE, SWP_SHOWWINDOW, WS_BORDER, WS_CAPTION, WS_CHILD, WS_DLGFRAME, WS_EX_APPWINDOW,
    WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_NOREDIRECTIONBITMAP, WS_EX_TOOLWINDOW,
    WS_EX_TRANSPARENT, WS_POPUP, WS_THICKFRAME,
};

const WM_SPAWN_WORKER: u32 = 0x052C;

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

unsafe extern "system" fn find_defview_owner_proc(hwnd: HWND, lparam: LPARAM) -> i32 {
    let defview = to_wide("SHELLDLL_DefView");
    let child = FindWindowExW(hwnd, ptr::null_mut(), defview.as_ptr(), ptr::null());
    if !child.is_null() {
        let out = &mut *(lparam as *mut (HWND, HWND));
        out.0 = hwnd;
        out.1 = child;
        return 0;
    }
    1
}

/// Clean-room Windows 10 & Windows 11 24H2 (Raised Desktop) embedding:
/// - Sends `0x052C` to `Progman`.
/// - On 24H2 (`WS_EX_NOREDIRECTIONBITMAP` on `Progman`), parents directly to `Progman`
///   and Z-orders strictly behind `SHELLDLL_DefView`.
/// - On classic Windows 10 / 11 <=23H2, parents to the sibling `WorkerW` behind the
///   top-level window hosting `SHELLDLL_DefView`.
pub fn embed_wallpaper(hwnd_val: isize) -> String {
    let child = hwnd_val as HWND;
    if child.is_null() {
        return "err:null_hwnd".to_string();
    }
    let progman_cls = to_wide("Progman");
    let defview_cls = to_wide("SHELLDLL_DefView");
    let workerw_cls = to_wide("WorkerW");

    unsafe {
        let progman = FindWindowW(progman_cls.as_ptr(), ptr::null());
        if progman.is_null() {
            return "err:no_progman".to_string();
        }

        let mut result: usize = 0;
        SendMessageTimeoutW(
            progman,
            WM_SPAWN_WORKER,
            0xD as WPARAM,
            0x1 as LPARAM,
            SMTO_ABORTIFHUNG,
            1000,
            &mut result,
        );

        let progman_ex = GetWindowLongW(progman, GWL_EXSTYLE) as u32;
        let is_raised = (progman_ex & (WS_EX_NOREDIRECTIONBITMAP as u32)) != 0;

        let mut prect: RECT = std::mem::zeroed();
        let (pw, ph) = if GetWindowRect(progman, &mut prect) != 0 {
            (
                (prect.right - prect.left).max(1),
                (prect.bottom - prect.top).max(1),
            )
        } else {
            (GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN))
        };

        // Disable Windows 11 rounded corners so no real desktop peeks behind corners
        let corner_pref: u32 = 1; // DWMWCP_DONOTROUND
        let _ = DwmSetWindowAttribute(
            child,
            33, // DWMWA_WINDOW_CORNER_PREFERENCE
            (&corner_pref as *const u32).cast(),
            size_of::<u32>() as u32,
        );

        // Strip popup/frame/border styles and convert to borderless child
        let mut style = GetWindowLongW(child, GWL_STYLE) as u32;
        style &= !(WS_POPUP | WS_CAPTION | WS_THICKFRAME | WS_BORDER | WS_DLGFRAME);
        style |= WS_CHILD;
        SetWindowLongW(child, GWL_STYLE, style as i32);

        // Strip WS_EX_LAYERED/WS_EX_TRANSPARENT so child renders visibly on Win11 24H2 Progman
        let mut ex = GetWindowLongW(child, GWL_EXSTYLE) as u32;
        ex &= !(WS_EX_LAYERED | WS_EX_TRANSPARENT);
        ex |= WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW;
        SetWindowLongW(child, GWL_EXSTYLE, ex as i32);

        if is_raised {
            let defview = FindWindowExW(progman, ptr::null_mut(), defview_cls.as_ptr(), ptr::null());
            SetParent(child, progman);
            let insert_after = if !defview.is_null() {
                defview
            } else {
                ptr::null_mut()
            };
            SetWindowPos(
                child,
                insert_after,
                0,
                0,
                pw,
                ph,
                SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED,
            );
            return "ok:raised".to_string();
        }

        // Classic WorkerW path
        let mut found: (HWND, HWND) = (ptr::null_mut(), ptr::null_mut());
        EnumWindows(
            Some(find_defview_owner_proc),
            (&mut found as *mut (HWND, HWND)) as LPARAM,
        );
        let mut workerw: HWND = ptr::null_mut();
        if !found.0.is_null() {
            workerw = FindWindowExW(ptr::null_mut(), found.0, workerw_cls.as_ptr(), ptr::null());
        }
        if workerw.is_null() {
            workerw = FindWindowExW(progman, ptr::null_mut(), workerw_cls.as_ptr(), ptr::null());
        }
        let target = if !workerw.is_null() { workerw } else { progman };
        let mut trect: RECT = std::mem::zeroed();
        let (tw, th) = if GetWindowRect(target, &mut trect) != 0 {
            (
                (trect.right - trect.left).max(1),
                (trect.bottom - trect.top).max(1),
            )
        } else {
            (pw, ph)
        };
        SetParent(child, target);
        SetWindowPos(
            child,
            ptr::null_mut(),
            0,
            0,
            tw,
            th,
            SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED,
        );
        "ok:workerw".to_string()
    }
}

pub fn set_static_wallpaper(path: &str) -> String {
    let w = to_wide(path);
    let ok = unsafe {
        SystemParametersInfoW(
            SPI_SETDESKWALLPAPER,
            0,
            w.as_ptr() as *mut _,
            SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
        )
    };
    if ok != 0 {
        "ok".to_string()
    } else {
        "err:spi_failed".to_string()
    }
}

struct PauseScanCtx {
    self_pid: u32,
    screen_w: i32,
    screen_h: i32,
    check_fs: bool,
    check_max: bool,
    reason: Option<&'static str>,
}

unsafe extern "system" fn enum_pause_check(hwnd: HWND, lparam: LPARAM) -> i32 {
    let ctx = &mut *(lparam as *mut PauseScanCtx);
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
    let mut pid: u32 = 0;
    GetWindowThreadProcessId(hwnd, &mut pid);
    if pid == 0 || pid == ctx.self_pid {
        return 1;
    }

    if ctx.check_max && IsZoomed(hwnd) != 0 {
        ctx.reason = Some("maximized");
        return 0;
    }
    if ctx.check_fs {
        let mut r: RECT = std::mem::zeroed();
        if GetWindowRect(hwnd, &mut r) != 0 {
            let tol = 2;
            if r.left <= tol
                && r.top <= tol
                && r.right >= ctx.screen_w - tol
                && r.bottom >= ctx.screen_h - tol
            {
                ctx.reason = Some("fullscreen");
                return 0;
            }
        }
    }
    1
}

pub fn check_pause_reason(
    self_pid: u32,
    pause_fs: bool,
    pause_max: bool,
    pause_bat: bool,
) -> Option<&'static str> {
    if pause_bat {
        let mut sps: SYSTEM_POWER_STATUS = unsafe { std::mem::zeroed() };
        if unsafe { GetSystemPowerStatus(&mut sps) } != 0 {
            if sps.ACLineStatus == 0 || sps.SystemStatusFlag == 1 {
                return Some("battery");
            }
        }
    }
    if !pause_fs && !pause_max {
        return None;
    }
    let mut ctx = PauseScanCtx {
        self_pid,
        screen_w: unsafe { GetSystemMetrics(SM_CXSCREEN) },
        screen_h: unsafe { GetSystemMetrics(SM_CYSCREEN) },
        check_fs: pause_fs,
        check_max: pause_max,
        reason: None,
    };
    unsafe {
        EnumWindows(
            Some(enum_pause_check),
            (&mut ctx as *mut PauseScanCtx) as LPARAM,
        );
    }
    ctx.reason
}
