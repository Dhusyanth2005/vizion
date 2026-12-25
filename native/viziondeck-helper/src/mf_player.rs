use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Mutex, OnceLock};
use std::thread;

use windows::core::{implement, Interface, BSTR, HSTRING, PCWSTR};
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::{
    D3D11CreateDevice, ID3D11Device, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
    D3D11_CREATE_DEVICE_VIDEO_SUPPORT, D3D11_SDK_VERSION,
};
use windows::Win32::Graphics::Gdi::CreateSolidBrush;
use windows::Win32::Media::MediaFoundation::{
    CLSID_MFMediaEngineClassFactory, IMFMediaEngine, IMFMediaEngineClassFactory,
    IMFMediaEngineEx, IMFMediaEngineNotify, IMFMediaEngineNotify_Impl, IMFDXGIDeviceManager,
    MFARGB, MFCreateAttributes, MFCreateDXGIDeviceManager, MFShutdown, MFStartup,
    MFVideoNormalizedRect, MFSTARTUP_FULL, MF_MEDIA_ENGINE_AUDIOONLY, MF_MEDIA_ENGINE_CALLBACK,
    MF_MEDIA_ENGINE_DXGI_MANAGER, MF_MEDIA_ENGINE_EVENT_CANPLAY, MF_MEDIA_ENGINE_EVENT_ENDED,
    MF_MEDIA_ENGINE_EVENT_FORMATCHANGE, MF_MEDIA_ENGINE_EVENT_LOADEDMETADATA,
    MF_MEDIA_ENGINE_PLAYBACK_HWND, MF_MEDIA_ENGINE_REAL_TIME_MODE,
    MF_MEDIA_ENGINE_VIDEO_OUTPUT_FORMAT, MF_VERSION,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::ProcessStatus::K32EmptyWorkingSet;
use windows::Win32::System::Threading::GetCurrentProcess;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetClientRect,
    GetSystemMetrics, PeekMessageW, RegisterClassW, TranslateMessage, MSG, PM_REMOVE,
    SM_CXSCREEN, SM_CYSCREEN, WNDCLASSW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_POPUP,
};

use crate::wallpaper;

const DXGI_FORMAT_B8G8R8A8_UNORM: u32 = 87;

pub enum MfCmd {
    Play {
        path: String,
        muted: bool,
        speed: f64,
    },
    SetMuted(bool),
    SetSpeed(f64),
    SetPaused(bool),
    Stop,
}

#[implement(IMFMediaEngineNotify)]
struct MfNotify {
    tx: Sender<u32>,
}

impl IMFMediaEngineNotify_Impl for MfNotify_Impl {
    fn EventNotify(
        &self,
        event: u32,
        _param1: usize,
        _param2: u32,
    ) -> windows::core::Result<()> {
        if event == MF_MEDIA_ENGINE_EVENT_CANPLAY.0 as u32
            || event == MF_MEDIA_ENGINE_EVENT_LOADEDMETADATA.0 as u32
            || event == MF_MEDIA_ENGINE_EVENT_FORMATCHANGE.0 as u32
            || event == MF_MEDIA_ENGINE_EVENT_ENDED.0 as u32
        {
            let _ = self.tx.send(event);
        }
        Ok(())
    }
}

/// Scales the video to cover the full HWND without black letterbox bars
/// (matching CSS `object-fit: cover` on 16:10, 16:9, 3:2, and ultrawide displays).
unsafe fn apply_cover_rect(hwnd: HWND, eng: &IMFMediaEngine) {
    let mut dst = RECT::default();
    if GetClientRect(hwnd, &mut dst).is_err() {
        return;
    }
    let dst_w = (dst.right - dst.left) as f32;
    let dst_h = (dst.bottom - dst.top) as f32;
    if dst_w <= 1.0 || dst_h <= 1.0 {
        return;
    }

    let mut vw: u32 = 0;
    let mut vh: u32 = 0;
    let src = if eng.GetNativeVideoSize(Some(&mut vw), Some(&mut vh)).is_ok() && vw > 0 && vh > 0 {
        let video_ar = (vw as f32) / (vh as f32);
        let dst_ar = dst_w / dst_h;
        if video_ar > dst_ar {
            // Video is wider than screen: crop left/right symmetrically
            let frac = (dst_ar / video_ar).clamp(0.01, 1.0);
            let pad = (1.0 - frac) * 0.5;
            MFVideoNormalizedRect {
                left: pad,
                top: 0.0,
                right: 1.0 - pad,
                bottom: 1.0,
            }
        } else {
            // Video is taller than screen: crop top/bottom symmetrically
            let frac = (video_ar / dst_ar).clamp(0.01, 1.0);
            let pad = (1.0 - frac) * 0.5;
            MFVideoNormalizedRect {
                left: 0.0,
                top: pad,
                right: 1.0,
                bottom: 1.0 - pad,
            }
        }
    } else {
        MFVideoNormalizedRect {
            left: 0.0,
            top: 0.0,
            right: 1.0,
            bottom: 1.0,
        }
    };

    let bg = MFARGB {
        rgbBlue: 0,
        rgbGreen: 0,
        rgbRed: 0,
        rgbAlpha: 255,
    };
    if let Ok(eng_ex) = eng.cast::<IMFMediaEngineEx>() {
        let _ = eng_ex.UpdateVideoStream(Some(&src), Some(&dst), Some(&bg));
    }
}

unsafe extern "system" fn wnd_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    DefWindowProcW(hwnd, msg, wparam, lparam)
}

fn ensure_class() {
    static REGISTERED: OnceLock<()> = OnceLock::new();
    REGISTERED.get_or_init(|| unsafe {
        let hinst = GetModuleHandleW(PCWSTR::null()).unwrap_or_default();
        let cls_name = HSTRING::from("VizionDeckMFWallpaper");
        let wc = WNDCLASSW {
            lpfnWndProc: Some(wnd_proc),
            hInstance: hinst.into(),
            hbrBackground: CreateSolidBrush(COLORREF(0x00000000)),
            lpszClassName: PCWSTR(cls_name.as_ptr()),
            ..Default::default()
        };
        let _ = RegisterClassW(&wc);
    });
}

fn run_player_thread(rx: Receiver<MfCmd>) {
    ensure_class();

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        if MFStartup(MF_VERSION, MFSTARTUP_FULL).is_err() {
            CoUninitialize();
            return;
        }

        let mut hwnd: Option<HWND> = None;
        let mut engine: Option<IMFMediaEngine> = None;
        let mut paused = false;
        let mut last_trim = std::time::Instant::now();
        let (evt_tx, evt_rx) = mpsc::channel::<u32>();

        // Create D3D11 hardware device + DXGI Device Manager once so decoded video frames
        // live in GPU VRAM (D3D11VA) instead of system RAM!
        let dxgi_mgr: Option<IMFDXGIDeviceManager> = (|| -> Option<IMFDXGIDeviceManager> {
            let mut d3d_dev: Option<ID3D11Device> = None;
            let flags = D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT;
            D3D11CreateDevice(
                None,
                D3D_DRIVER_TYPE_HARDWARE,
                None,
                flags,
                None,
                D3D11_SDK_VERSION,
                Some(&mut d3d_dev),
                None,
                None,
            )
            .ok()?;
            let dev = d3d_dev?;
            // Enable multithread protection for Media Foundation hardware decode
            if let Ok(mt) = windows::core::Interface::cast::<windows::Win32::Graphics::Direct3D11::ID3D11Multithread>(&dev) {
                let _ = mt.SetMultithreadProtected(true);
            }
            let mut reset_token: u32 = 0;
            let mut mgr: Option<IMFDXGIDeviceManager> = None;
            MFCreateDXGIDeviceManager(&mut reset_token, &mut mgr).ok()?;
            let mgr = mgr?;
            mgr.ResetDevice(&dev, reset_token).ok()?;
            Some(mgr)
        })();

        let destroy_active = |h_opt: &mut Option<HWND>, e_opt: &mut Option<IMFMediaEngine>| {
            if let Some(eng) = e_opt.take() {
                let _ = eng.Shutdown();
            }
            if let Some(h) = h_opt.take() {
                let _ = DestroyWindow(h);
            }
            let _ = K32EmptyWorkingSet(GetCurrentProcess());
        };

        let create_and_play = |path: &str,
                               want_muted: bool,
                               want_speed: f64,
                               want_paused: bool,
                               h_opt: &mut Option<HWND>,
                               e_opt: &mut Option<IMFMediaEngine>|
         -> bool {
            // Reuse existing HWND if present; otherwise create and embed behind desktop icons
            let target_hwnd = if let Some(h) = *h_opt {
                h
            } else {
                let hinst = GetModuleHandleW(PCWSTR::null()).unwrap_or_default();
                let cls_name = HSTRING::from("VizionDeckMFWallpaper");
                let w = GetSystemMetrics(SM_CXSCREEN).max(1);
                let h = GetSystemMetrics(SM_CYSCREEN).max(1);
                let created = CreateWindowExW(
                    WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
                    PCWSTR(cls_name.as_ptr()),
                    PCWSTR::null(),
                    WS_POPUP,
                    0,
                    0,
                    w,
                    h,
                    None,
                    None,
                    hinst,
                    None,
                );
                let created = match created {
                    Ok(c) if !c.0.is_null() => c,
                    _ => return false,
                };
                let embed_res = wallpaper::embed_wallpaper(created.0 as isize);
                if !embed_res.starts_with("ok:") {
                    let _ = DestroyWindow(created);
                    return false;
                }
                *h_opt = Some(created);
                created
            };

            if let Some(old) = e_opt.take() {
                let _ = old.Shutdown();
            }

            let factory: IMFMediaEngineClassFactory = match CoCreateInstance(
                &CLSID_MFMediaEngineClassFactory,
                None,
                CLSCTX_INPROC_SERVER,
            ) {
                Ok(f) => f,
                Err(_) => return false,
            };

            let mut attrs = None;
            if MFCreateAttributes(&mut attrs, 4).is_err() {
                return false;
            }
            let attrs = match attrs {
                Some(a) => a,
                None => return false,
            };
            let notify: IMFMediaEngineNotify = MfNotify { tx: evt_tx.clone() }.into();
            let _ = attrs.SetUnknown(&MF_MEDIA_ENGINE_CALLBACK, &notify);
            let _ = attrs.SetUINT64(&MF_MEDIA_ENGINE_PLAYBACK_HWND, target_hwnd.0 as u64);
            let _ = attrs.SetUINT32(&MF_MEDIA_ENGINE_VIDEO_OUTPUT_FORMAT, DXGI_FORMAT_B8G8R8A8_UNORM);
            if let Some(ref mgr) = dxgi_mgr {
                let _ = attrs.SetUnknown(&MF_MEDIA_ENGINE_DXGI_MANAGER, mgr);
            }

            // REAL_TIME_MODE minimizes MF's read-ahead / frame buffer pool to cut RAM usage
            let flags = (MF_MEDIA_ENGINE_REAL_TIME_MODE.0 as u32)
                & !(MF_MEDIA_ENGINE_AUDIOONLY.0 as u32);
            let eng = match factory.CreateInstance(flags, &attrs) {
                Ok(e) => e,
                Err(_) => return false,
            };

            let _ = eng.SetLoop(true);
            let _ = eng.SetMuted(want_muted);
            let _ = eng.SetPlaybackRate(want_speed.clamp(0.25, 2.0));
            let bstr = BSTR::from(path);
            let _ = eng.SetSource(&bstr);
            let _ = eng.Load();
            apply_cover_rect(target_hwnd, &eng);
            if !want_paused {
                let _ = eng.Play();
            }
            *e_opt = Some(eng);
            true
        };

        'outer: loop {
            // Drain Win32 messages for the child HWND
            let mut msg = MSG::default();
            while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }

            // Ensure cover scaling applies & playback starts once metadata/canplay arrives
            while let Ok(evt) = evt_rx.try_recv() {
                if let Some(ref eng) = engine {
                    if let Some(h) = hwnd {
                        apply_cover_rect(h, eng);
                    }
                    if evt == MF_MEDIA_ENGINE_EVENT_ENDED.0 as u32 {
                        let _ = eng.SetCurrentTime(0.0);
                        let _ = K32EmptyWorkingSet(GetCurrentProcess());
                        last_trim = std::time::Instant::now();
                    } else if evt == MF_MEDIA_ENGINE_EVENT_LOADEDMETADATA.0 as u32 {
                        let _ = K32EmptyWorkingSet(GetCurrentProcess());
                        last_trim = std::time::Instant::now();
                    }
                    if !paused {
                        let _ = eng.Play();
                    }
                }
            }

            // Periodically trim MF's read-ahead/cache working-set pages while playing
            if engine.is_some() && !paused && last_trim.elapsed() >= std::time::Duration::from_secs(5) {
                let _ = K32EmptyWorkingSet(GetCurrentProcess());
                last_trim = std::time::Instant::now();
            }

            // Wait up to 30ms for commands so CPU stays ~0%
            match rx.recv_timeout(std::time::Duration::from_millis(30)) {
                Ok(cmd) => match cmd {
                    MfCmd::Play {
                        path,
                        muted,
                        speed,
                    } => {
                        let ok = create_and_play(&path, muted, speed, paused, &mut hwnd, &mut engine);
                        if !ok {
                            destroy_active(&mut hwnd, &mut engine);
                        }
                    }
                    MfCmd::SetMuted(muted) => {
                        if let Some(ref eng) = engine {
                            let _ = eng.SetMuted(muted);
                        }
                    }
                    MfCmd::SetSpeed(s) => {
                        let speed = s.clamp(0.25, 2.0);
                        if let Some(ref eng) = engine {
                            let _ = eng.SetPlaybackRate(speed);
                        }
                    }
                    MfCmd::SetPaused(p) => {
                        paused = p;
                        if let Some(ref eng) = engine {
                            if paused {
                                let _ = eng.Pause();
                                let _ = K32EmptyWorkingSet(GetCurrentProcess());
                            } else {
                                let _ = eng.Play();
                            }
                        }
                    }
                    MfCmd::Stop => {
                        paused = false;
                        destroy_active(&mut hwnd, &mut engine);
                    }
                },
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => break 'outer,
            }
        }

        destroy_active(&mut hwnd, &mut engine);
        let _ = MFShutdown();
        CoUninitialize();
    }
}

static PLAYER_TX: OnceLock<Mutex<Option<Sender<MfCmd>>>> = OnceLock::new();

pub fn send(cmd: MfCmd) {
    let lock = PLAYER_TX.get_or_init(|| {
        let (tx, rx) = mpsc::channel::<MfCmd>();
        thread::spawn(move || run_player_thread(rx));
        Mutex::new(Some(tx))
    });
    if let Ok(guard) = lock.lock() {
        if let Some(ref tx) = *guard {
            let _ = tx.send(cmd);
        }
    }
}
