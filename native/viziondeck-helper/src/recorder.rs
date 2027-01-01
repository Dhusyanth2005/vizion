use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Write;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use windows::core::{Interface, HSTRING};
use windows::Win32::Foundation::{HMODULE, POINT, RECT};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::{
    D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D,
    D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_MAPPED_SUBRESOURCE,
    D3D11_MAP_READ, D3D11_SDK_VERSION, D3D11_TEXTURE2D_DESC, D3D11_USAGE_STAGING,
};
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
use windows::Win32::Graphics::Dxgi::{
    IDXGIAdapter, IDXGIDevice, IDXGIOutput, IDXGIOutput1, IDXGIOutputDuplication,
    IDXGIResource, DXGI_ERROR_ACCESS_LOST, DXGI_ERROR_WAIT_TIMEOUT, DXGI_OUTDUPL_FRAME_INFO,
};
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC,
    SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, SRCCOPY,
};
use windows::Win32::Media::Audio::{
    eCapture, eConsole, eRender, IAudioCaptureClient, IAudioClient, IMMDeviceEnumerator,
    MMDeviceEnumerator, AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, WAVEFORMATEX,
    WAVEFORMATEXTENSIBLE,
};
use windows::Win32::Media::MediaFoundation::{
    IMFSinkWriter, MFAudioFormat_AAC, MFAudioFormat_PCM, MFCreateAttributes, MFCreateMemoryBuffer,
    MFCreateMediaType, MFCreateSample, MFCreateSinkWriterFromURL, MFMediaType_Audio,
    MFMediaType_Video, MFShutdown, MFStartup, MFVideoFormat_H264, MFVideoFormat_RGB32,
    MFVideoInterlace_Progressive, MFSTARTUP_FULL, MF_MT_AUDIO_AVG_BYTES_PER_SECOND,
    MF_MT_AUDIO_BITS_PER_SAMPLE, MF_MT_AUDIO_BLOCK_ALIGNMENT, MF_MT_AUDIO_NUM_CHANNELS,
    MF_MT_AUDIO_SAMPLES_PER_SECOND, MF_MT_AVG_BITRATE, MF_MT_DEFAULT_STRIDE,
    MF_MT_FRAME_RATE, MF_MT_FRAME_SIZE, MF_MT_INTERLACE_MODE, MF_MT_MAJOR_TYPE,
    MF_MT_PIXEL_ASPECT_RATIO, MF_MT_SUBTYPE, MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, MF_VERSION,
};
use windows::Win32::Media::Multimedia::KSDATAFORMAT_SUBTYPE_IEEE_FLOAT;
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
    COINIT_MULTITHREADED,
};
use windows::Win32::System::SystemInformation::GetLocalTime;
use windows::Win32::UI::WindowsAndMessaging::{
    GetCursorPos, GetForegroundWindow, GetSystemMetrics, GetWindowRect, IsIconic, IsWindow,
    SetForegroundWindow, ShowWindow, PW_RENDERFULLCONTENT, SM_CXSCREEN, SM_CYSCREEN, SW_RESTORE,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON,
};

const WAVE_FORMAT_PCM: u16 = 1;

extern "system" {
    fn PrintWindow(hwnd: isize, hdc_blt: isize, n_flags: u32) -> i32;
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecStartReq {
    pub out_dir: String,
    pub source: String,
    pub fps: u32,
    pub quality: String,
    pub mic_enabled: bool,
    pub sys_audio_enabled: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CursorSample {
    pub t_ms: u64,
    pub x: i32,
    pub y: i32,
    pub norm_x: f32,
    pub norm_y: f32,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ClickEvent {
    pub t_ms: u64,
    pub x: i32,
    pub y: i32,
    pub norm_x: f32,
    pub norm_y: f32,
    pub button: &'static str,
    pub pressed: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingEventsFile {
    pub version: u32,
    pub video_path: String,
    pub source: String,
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub duration_ms: u64,
    pub cursor: Vec<CursorSample>,
    pub clicks: Vec<ClickEvent>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecStopResult {
    pub video_path: String,
    pub events_path: String,
    pub duration_ms: u64,
    pub width: u32,
    pub height: u32,
    pub fps: u32,
}

struct ActiveSession {
    stop_flag: Arc<AtomicBool>,
    paused_flag: Arc<AtomicBool>,
    join: Option<JoinHandle<Result<RecStopResult, String>>>,
}

static SESSION: OnceLock<Mutex<Option<ActiveSession>>> = OnceLock::new();

fn session_lock() -> &'static Mutex<Option<ActiveSession>> {
    SESSION.get_or_init(|| Mutex::new(None))
}

fn timestamp_slug() -> String {
    unsafe {
        let st = GetLocalTime();
        format!(
            "VizionDeck_{:04}{:02}{:02}_{:02}{:02}{:02}",
            st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond
        )
    }
}

pub fn start(req_json: &str) -> String {
    let req: RecStartReq = match serde_json::from_str(req_json) {
        Ok(r) => r,
        Err(e) => return format!("err:bad_json:{e}"),
    };

    let mut guard = match session_lock().lock() {
        Ok(g) => g,
        Err(_) => return "err:lock".to_string(),
    };
    if guard.is_some() {
        return "err:already_recording".to_string();
    }

    if let Err(e) = fs::create_dir_all(&req.out_dir) {
        return format!("err:mkdir:{e}");
    }

    let slug = timestamp_slug();
    let video_path = Path::new(&req.out_dir)
        .join(format!("{slug}.mp4"))
        .to_string_lossy()
        .to_string();
    let events_path = Path::new(&req.out_dir)
        .join(format!("{slug}.events.json"))
        .to_string_lossy()
        .to_string();

    let stop_flag = Arc::new(AtomicBool::new(false));
    let paused_flag = Arc::new(AtomicBool::new(false));
    let stop_c = Arc::clone(&stop_flag);
    let paused_c = Arc::clone(&paused_flag);

    let vp_ret = video_path.clone();
    let ep_ret = events_path.clone();

    let (init_tx, init_rx) = std::sync::mpsc::sync_channel::<Result<(), String>>(1);

    let handle = thread::Builder::new()
        .name("vd-recorder".to_string())
        .spawn(move || run_capture(req, video_path, events_path, stop_c, paused_c, init_tx))
        .map_err(|e| format!("spawn:{e}"));

    let join = match handle {
        Ok(j) => j,
        Err(e) => return format!("err:{e}"),
    };

    match init_rx.recv_timeout(Duration::from_secs(5)) {
        Ok(Ok(())) => {
            *guard = Some(ActiveSession {
                stop_flag,
                paused_flag,
                join: Some(join),
            });
            serde_json::json!({
                "ok": true,
                "videoPath": vp_ret,
                "eventsPath": ep_ret,
            })
            .to_string()
        }
        Ok(Err(e)) => {
            stop_flag.store(true, Ordering::SeqCst);
            let _ = join.join();
            format!("err:{e}")
        }
        Err(_) => {
            stop_flag.store(true, Ordering::SeqCst);
            let _ = join.join();
            "err:init_timeout".to_string()
        }
    }
}

pub fn pause_toggle() -> String {
    let guard = match session_lock().lock() {
        Ok(g) => g,
        Err(_) => return "err:lock".to_string(),
    };
    let Some(sess) = guard.as_ref() else {
        return "err:not_recording".to_string();
    };
    let prev = sess.paused_flag.load(Ordering::SeqCst);
    let next = !prev;
    sess.paused_flag.store(next, Ordering::SeqCst);
    if next { "ok:1".to_string() } else { "ok:0".to_string() }
}

pub fn stop() -> String {
    let mut sess_opt = {
        let mut guard = match session_lock().lock() {
            Ok(g) => g,
            Err(_) => return "err:lock".to_string(),
        };
        guard.take()
    };

    let Some(ref mut sess) = sess_opt else {
        return "err:not_recording".to_string();
    };
    sess.stop_flag.store(true, Ordering::SeqCst);
    if let Some(j) = sess.join.take() {
        match j.join() {
            Ok(Ok(res)) => serde_json::to_string(&res).unwrap_or_else(|_| "err:ser".to_string()),
            Ok(Err(e)) => format!("err:{e}"),
            Err(_) => "err:panic".to_string(),
        }
    } else {
        "err:no_thread".to_string()
    }
}

struct ComGuard;
impl Drop for ComGuard {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

struct MfGuard;
impl Drop for MfGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = MFShutdown();
        }
    }
}

fn target_hwnd_from_source(source: &str) -> Option<isize> {
    let rest = source.strip_prefix("win:")?;
    let h = rest.trim().parse::<isize>().ok()?;
    if h != 0 && unsafe { IsWindow(windows::Win32::Foundation::HWND(h as _)).as_bool() } {
        Some(h)
    } else {
        None
    }
}

fn capture_bounds(target_hwnd: Option<isize>) -> (i32, i32, u32, u32) {
    unsafe {
        if let Some(h) = target_hwnd {
            let hwnd = windows::Win32::Foundation::HWND(h as _);
            if !IsIconic(hwnd).as_bool() {
                let mut rc = RECT::default();
                if GetWindowRect(hwnd, &mut rc).is_ok() {
                    let rw = (rc.right - rc.left).max(0) as u32;
                    let rh = (rc.bottom - rc.top).max(0) as u32;
                    if rw >= 200 && rh >= 120 {
                        return (rc.left, rc.top, rw & !1, rh & !1);
                    }
                }
            }
        }
        let w = (GetSystemMetrics(SM_CXSCREEN).max(64) as u32) & !1;
        let h = (GetSystemMetrics(SM_CYSCREEN).max(64) as u32) & !1;
        (0, 0, w, h)
    }
}

struct GdiCapture {
    w: u32,
    h: u32,
    hdc_screen: windows::Win32::Graphics::Gdi::HDC,
    hdc_mem: windows::Win32::Graphics::Gdi::HDC,
    hbmp: windows::Win32::Graphics::Gdi::HBITMAP,
    bits: *mut u8,
}

impl GdiCapture {
    unsafe fn new(w: u32, h: u32) -> Result<Self, String> {
        let hdc_screen = GetDC(None);
        let hdc_mem = CreateCompatibleDC(hdc_screen);
        let bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w as i32,
                biHeight: -(h as i32), // top-down BGRA
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                biSizeImage: 0,
                biXPelsPerMeter: 0,
                biYPelsPerMeter: 0,
                biClrUsed: 0,
                biClrImportant: 0,
            },
            bmiColors: [Default::default(); 1],
        };
        let mut bits_ptr: *mut std::ffi::c_void = std::ptr::null_mut();
        let hbmp = CreateDIBSection(hdc_mem, &bmi, DIB_RGB_COLORS, &mut bits_ptr, None, 0)
            .map_err(|e| format!("dib:{e}"))?;
        SelectObject(hdc_mem, hbmp);
        Ok(Self {
            w,
            h,
            hdc_screen,
            hdc_mem,
            hbmp,
            bits: bits_ptr as *mut u8,
        })
    }

    unsafe fn grab(&self, target_hwnd: Option<isize>, ox: i32, oy: i32, out_buf: &mut [u8]) {
        let mut ok = false;
        if let Some(h) = target_hwnd {
            let hwnd = windows::Win32::Foundation::HWND(h as _);
            if IsIconic(hwnd).as_bool() {
                return;
            }
            let is_fg = GetForegroundWindow().0 as isize == h;
            if !is_fg && PrintWindow(h, self.hdc_mem.0 as isize, PW_RENDERFULLCONTENT) != 0 {
                ok = true;
            }
        }
        if !ok {
            let _ = BitBlt(
                self.hdc_mem,
                0,
                0,
                self.w as i32,
                self.h as i32,
                self.hdc_screen,
                ox,
                oy,
                SRCCOPY,
            );
        }
        let len = (self.w * self.h * 4) as usize;
        if !self.bits.is_null() && out_buf.len() >= len {
            std::ptr::copy_nonoverlapping(self.bits, out_buf.as_mut_ptr(), len);
        }
    }
}

impl Drop for GdiCapture {
    fn drop(&mut self) {
        unsafe {
            let _ = DeleteObject(self.hbmp);
            let _ = DeleteDC(self.hdc_mem);
            ReleaseDC(None, self.hdc_screen);
        }
    }
}

struct DxgiDup {
    _dev: ID3D11Device,
    ctx: ID3D11DeviceContext,
    dup: IDXGIOutputDuplication,
    staging: ID3D11Texture2D,
    w: u32,
    h: u32,
}

impl DxgiDup {
    unsafe fn new(w: u32, h: u32) -> Result<Self, String> {
        let mut dev_opt: Option<ID3D11Device> = None;
        let mut ctx_opt: Option<ID3D11DeviceContext> = None;
        D3D11CreateDevice(
            None,
            D3D_DRIVER_TYPE_HARDWARE,
            HMODULE::default(),
            D3D11_CREATE_DEVICE_BGRA_SUPPORT,
            None,
            D3D11_SDK_VERSION,
            Some(&mut dev_opt),
            None,
            Some(&mut ctx_opt),
        )
        .map_err(|e| format!("d3d11:{e}"))?;
        let dev = dev_opt.ok_or("no_d3d11_dev")?;
        let ctx = ctx_opt.ok_or("no_d3d11_ctx")?;

        let dxgi_dev: IDXGIDevice = dev.cast().map_err(|e| format!("dxgi_dev:{e}"))?;
        let adapter: IDXGIAdapter = dxgi_dev.GetAdapter().map_err(|e| format!("adapter:{e}"))?;
        let output: IDXGIOutput = adapter.EnumOutputs(0).map_err(|e| format!("output:{e}"))?;
        let output1: IDXGIOutput1 = output.cast().map_err(|e| format!("output1:{e}"))?;
        let dup = output1
            .DuplicateOutput(&dev)
            .map_err(|e| format!("dup:{e}"))?;

        let desc = D3D11_TEXTURE2D_DESC {
            Width: w,
            Height: h,
            MipLevels: 1,
            ArraySize: 1,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            SampleDesc: DXGI_SAMPLE_DESC {
                Count: 1,
                Quality: 0,
            },
            Usage: D3D11_USAGE_STAGING,
            BindFlags: 0,
            CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
            MiscFlags: 0,
        };
        let mut staging_opt: Option<ID3D11Texture2D> = None;
        dev.CreateTexture2D(&desc, None, Some(&mut staging_opt))
            .map_err(|e| format!("staging:{e}"))?;
        let staging = staging_opt.ok_or("no_staging")?;

        Ok(Self {
            _dev: dev,
            ctx,
            dup,
            staging,
            w,
            h,
        })
    }

    // Returns Ok(true) if a new frame was copied, Ok(false) on timeout (reuse previous), Err on access lost
    unsafe fn grab(&self, out_buf: &mut [u8]) -> Result<bool, windows::core::Error> {
        let mut info = DXGI_OUTDUPL_FRAME_INFO::default();
        let mut res_opt: Option<IDXGIResource> = None;
        match self.dup.AcquireNextFrame(4, &mut info, &mut res_opt) {
            Ok(()) => {}
            Err(e) if e.code() == DXGI_ERROR_WAIT_TIMEOUT => return Ok(false),
            Err(e) => return Err(e),
        }
        let Some(res) = res_opt else {
            let _ = self.dup.ReleaseFrame();
            return Ok(false);
        };
        let tex: ID3D11Texture2D = res.cast()?;
        self.ctx.CopyResource(&self.staging, &tex);
        let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
        if self
            .ctx
            .Map(&self.staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped))
            .is_ok()
        {
            let row_bytes = (self.w * 4) as usize;
            let src_base = mapped.pData as *const u8;
            let pitch = mapped.RowPitch as usize;
            for y in 0..self.h as usize {
                let src = src_base.add(y * pitch);
                let dst = out_buf.as_mut_ptr().add(y * row_bytes);
                std::ptr::copy_nonoverlapping(src, dst, row_bytes);
            }
            self.ctx.Unmap(&self.staging, 0);
        }
        let _ = self.dup.ReleaseFrame();
        Ok(true)
    }
}

struct WasapiCap {
    client: IAudioClient,
    cap: IAudioCaptureClient,
    sample_rate: u32,
    channels: u16,
    is_float: bool,
    bits_per_sample: u16,
}

impl WasapiCap {
    unsafe fn open(loopback: bool) -> Option<Self> {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
        let flow = if loopback { eRender } else { eCapture };
        let dev = enumerator.GetDefaultAudioEndpoint(flow, eConsole).ok()?;
        let client: IAudioClient = dev.Activate(CLSCTX_ALL, None).ok()?;
        let mix_ptr: *mut WAVEFORMATEX = client.GetMixFormat().ok()?;
        if mix_ptr.is_null() {
            return None;
        }
        let wf = *mix_ptr;
        let sample_rate = wf.nSamplesPerSec;
        let channels = wf.nChannels;
        let bits_per_sample = wf.wBitsPerSample;
        let is_float = if wf.wFormatTag == 3 {
            true
        } else if wf.wFormatTag == 0xFFFE {
            let ext_ptr = mix_ptr as *const WAVEFORMATEXTENSIBLE;
            let sub = std::ptr::addr_of!((*ext_ptr).SubFormat).read_unaligned();
            sub == KSDATAFORMAT_SUBTYPE_IEEE_FLOAT
        } else {
            wf.wFormatTag != WAVE_FORMAT_PCM as u16 && bits_per_sample == 32
        };

        let flags = if loopback {
            AUDCLNT_STREAMFLAGS_LOOPBACK
        } else {
            0
        };
        let res = client.Initialize(AUDCLNT_SHAREMODE_SHARED, flags, 2_000_000, 0, mix_ptr, None);
        CoTaskMemFree(Some(mix_ptr as *const _));
        if res.is_err() {
            return None;
        }
        let cap: IAudioCaptureClient = client.GetService().ok()?;
        if client.Start().is_err() {
            return None;
        }
        Some(Self {
            client,
            cap,
            sample_rate,
            channels,
            is_float,
            bits_per_sample,
        })
    }

    // Drain available audio and resample to 48kHz stereo f32 (-1..1)
    unsafe fn drain_stereo_48k(&self, out: &mut Vec<[f32; 2]>) {
        loop {
            let Ok(pkt_len) = self.cap.GetNextPacketSize() else {
                break;
            };
            if pkt_len == 0 {
                break;
            }
            let mut data_ptr: *mut u8 = std::ptr::null_mut();
            let mut frames: u32 = 0;
            let mut flags: u32 = 0;
            if self
                .cap
                .GetBuffer(&mut data_ptr, &mut frames, &mut flags, None, None)
                .is_err()
            {
                break;
            }
            if frames > 0 && !data_ptr.is_null() {
                let silent = (flags & 2) != 0; // AUDCLNT_BUFFERFLAGS_SILENT
                let ch = self.channels.max(1) as usize;
                let mut tmp: Vec<[f32; 2]> = Vec::with_capacity(frames as usize);
                if silent {
                    tmp.resize(frames as usize, [0.0, 0.0]);
                } else if self.is_float && self.bits_per_sample == 32 {
                    let fslice =
                        std::slice::from_raw_parts(data_ptr as *const f32, frames as usize * ch);
                    for i in 0..frames as usize {
                        let l = fslice[i * ch];
                        let r = if ch > 1 { fslice[i * ch + 1] } else { l };
                        tmp.push([l, r]);
                    }
                } else if self.bits_per_sample == 16 {
                    let islice =
                        std::slice::from_raw_parts(data_ptr as *const i16, frames as usize * ch);
                    for i in 0..frames as usize {
                        let l = islice[i * ch] as f32 / 32768.0;
                        let r = if ch > 1 {
                            islice[i * ch + 1] as f32 / 32768.0
                        } else {
                            l
                        };
                        tmp.push([l, r]);
                    }
                } else {
                    tmp.resize(frames as usize, [0.0, 0.0]);
                }

                if self.sample_rate == 48_000 || tmp.is_empty() {
                    out.extend_from_slice(&tmp);
                } else {
                    let out_n = ((tmp.len() as u64 * 48_000) / self.sample_rate as u64).max(1) as usize;
                    let ratio = tmp.len() as f32 / out_n as f32;
                    for i in 0..out_n {
                        let pos = i as f32 * ratio;
                        let idx = (pos as usize).min(tmp.len() - 1);
                        let next = (idx + 1).min(tmp.len() - 1);
                        let frac = pos - idx as f32;
                        let l = tmp[idx][0] + (tmp[next][0] - tmp[idx][0]) * frac;
                        let r = tmp[idx][1] + (tmp[next][1] - tmp[idx][1]) * frac;
                        out.push([l, r]);
                    }
                }
            }
            let _ = self.cap.ReleaseBuffer(frames);
        }
    }
}

impl Drop for WasapiCap {
    fn drop(&mut self) {
        unsafe {
            let _ = self.client.Stop();
        }
    }
}

fn create_sink_writer(
    video_path: &str,
    w: u32,
    h: u32,
    fps: u32,
    bitrate: u32,
    with_audio: bool,
) -> Result<(IMFSinkWriter, u32, Option<u32>), String> {
    unsafe {
        let mut attrs = None;
        MFCreateAttributes(&mut attrs, 1).map_err(|e| format!("mf_attrs:{e}"))?;
        let attrs = attrs.unwrap();
        let _ = attrs.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1);

        let writer = MFCreateSinkWriterFromURL(&HSTRING::from(video_path), None, &attrs)
            .map_err(|e| format!("sink_writer:{e}"))?;

        // Video output (H.264)
        let out_mt = MFCreateMediaType().map_err(|e| format!("v_out_mt:{e}"))?;
        out_mt.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video).map_err(|e| e.to_string())?;
        out_mt.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_H264).map_err(|e| e.to_string())?;
        out_mt.SetUINT32(&MF_MT_AVG_BITRATE, bitrate).map_err(|e| e.to_string())?;
        out_mt.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32).map_err(|e| e.to_string())?;
        out_mt.SetUINT64(&MF_MT_FRAME_SIZE, ((w as u64) << 32) | (h as u64)).map_err(|e| e.to_string())?;
        out_mt.SetUINT64(&MF_MT_FRAME_RATE, ((fps as u64) << 32) | 1).map_err(|e| e.to_string())?;
        out_mt.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, (1u64 << 32) | 1).map_err(|e| e.to_string())?;
        let v_stream = writer.AddStream(&out_mt).map_err(|e| format!("v_add:{e}"))?;

        // Video input (RGB32 top-down)
        let in_mt = MFCreateMediaType().map_err(|e| format!("v_in_mt:{e}"))?;
        in_mt.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video).map_err(|e| e.to_string())?;
        in_mt.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_RGB32).map_err(|e| e.to_string())?;
        in_mt.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32).map_err(|e| e.to_string())?;
        in_mt.SetUINT32(&MF_MT_DEFAULT_STRIDE, w * 4).map_err(|e| e.to_string())?;
        in_mt.SetUINT64(&MF_MT_FRAME_SIZE, ((w as u64) << 32) | (h as u64)).map_err(|e| e.to_string())?;
        in_mt.SetUINT64(&MF_MT_FRAME_RATE, ((fps as u64) << 32) | 1).map_err(|e| e.to_string())?;
        in_mt.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, (1u64 << 32) | 1).map_err(|e| e.to_string())?;
        writer.SetInputMediaType(v_stream, &in_mt, None).map_err(|e| format!("v_in:{e}"))?;

        let mut a_stream_opt = None;
        if with_audio {
            if let Ok(a_out) = MFCreateMediaType() {
                let ok_out = a_out.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio).is_ok()
                    && a_out.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_AAC).is_ok()
                    && a_out.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16).is_ok()
                    && a_out.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, 48_000).is_ok()
                    && a_out.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, 2).is_ok()
                    && a_out.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, 24_000).is_ok();
                if ok_out {
                    if let Ok(a_idx) = writer.AddStream(&a_out) {
                        if let Ok(a_in) = MFCreateMediaType() {
                            let ok_in = a_in.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio).is_ok()
                                && a_in.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_PCM).is_ok()
                                && a_in.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16).is_ok()
                                && a_in.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, 48_000).is_ok()
                                && a_in.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, 2).is_ok()
                                && a_in.SetUINT32(&MF_MT_AUDIO_BLOCK_ALIGNMENT, 4).is_ok()
                                && a_in.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, 192_000).is_ok();
                            if ok_in && writer.SetInputMediaType(a_idx, &a_in, None).is_ok() {
                                a_stream_opt = Some(a_idx);
                            }
                        }
                    }
                }
            }
        }

        writer.BeginWriting().map_err(|e| format!("begin_write:{e}"))?;
        Ok((writer, v_stream, a_stream_opt))
    }
}

fn write_video_sample(
    writer: &IMFSinkWriter,
    stream: u32,
    buf_bytes: &[u8],
    ts_hns: i64,
    dur_hns: i64,
) -> Result<(), String> {
    unsafe {
        let mf_buf = MFCreateMemoryBuffer(buf_bytes.len() as u32).map_err(|e| e.to_string())?;
        let mut dst_ptr = std::ptr::null_mut();
        mf_buf.Lock(&mut dst_ptr, None, None).map_err(|e| e.to_string())?;
        std::ptr::copy_nonoverlapping(buf_bytes.as_ptr(), dst_ptr, buf_bytes.len());
        mf_buf.Unlock().map_err(|e| e.to_string())?;
        mf_buf.SetCurrentLength(buf_bytes.len() as u32).map_err(|e| e.to_string())?;

        let sample = MFCreateSample().map_err(|e| e.to_string())?;
        sample.AddBuffer(&mf_buf).map_err(|e| e.to_string())?;
        sample.SetSampleTime(ts_hns).map_err(|e| e.to_string())?;
        sample.SetSampleDuration(dur_hns).map_err(|e| e.to_string())?;
        writer.WriteSample(stream, &sample).map_err(|e| e.to_string())?;
        Ok(())
    }
}

fn write_audio_sample(
    writer: &IMFSinkWriter,
    stream: u32,
    pcm_i16: &[i16],
    ts_hns: i64,
) -> Result<(), String> {
    if pcm_i16.is_empty() {
        return Ok(());
    }
    let byte_len = pcm_i16.len() * 2;
    let frames = (pcm_i16.len() / 2) as i64;
    let dur_hns = (frames * 10_000_000) / 48_000;
    unsafe {
        let mf_buf = MFCreateMemoryBuffer(byte_len as u32).map_err(|e| e.to_string())?;
        let mut dst_ptr = std::ptr::null_mut();
        mf_buf.Lock(&mut dst_ptr, None, None).map_err(|e| e.to_string())?;
        std::ptr::copy_nonoverlapping(pcm_i16.as_ptr() as *const u8, dst_ptr, byte_len);
        mf_buf.Unlock().map_err(|e| e.to_string())?;
        mf_buf.SetCurrentLength(byte_len as u32).map_err(|e| e.to_string())?;

        let sample = MFCreateSample().map_err(|e| e.to_string())?;
        sample.AddBuffer(&mf_buf).map_err(|e| e.to_string())?;
        sample.SetSampleTime(ts_hns).map_err(|e| e.to_string())?;
        sample.SetSampleDuration(dur_hns).map_err(|e| e.to_string())?;
        writer.WriteSample(stream, &sample).map_err(|e| e.to_string())?;
        Ok(())
    }
}

fn run_capture(
    req: RecStartReq,
    video_path: String,
    events_path: String,
    stop_flag: Arc<AtomicBool>,
    paused_flag: Arc<AtomicBool>,
    init_tx: std::sync::mpsc::SyncSender<Result<(), String>>,
) -> Result<RecStopResult, String> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
    let _com_guard = ComGuard;

    unsafe {
        MFStartup(MF_VERSION, MFSTARTUP_FULL).map_err(|e| format!("mf_start:{e}"))?;
    }
    let _mf_guard = MfGuard;

    let target_hwnd = target_hwnd_from_source(&req.source);
    if let Some(h) = target_hwnd {
        unsafe {
            let hwnd = windows::Win32::Foundation::HWND(h as _);
            if IsIconic(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_RESTORE);
                let _ = SetForegroundWindow(hwnd);
                thread::sleep(Duration::from_millis(220));
            }
        }
    }
    let (ox, oy, w, h) = capture_bounds(target_hwnd);
    let fps = req.fps.clamp(15, 60);
    let bitrate = if req.quality.eq_ignore_ascii_case("4k") {
        24_000_000
    } else {
        10_000_000
    };

    let sys_cap = if req.sys_audio_enabled {
        unsafe { WasapiCap::open(true) }
    } else {
        None
    };
    let mic_cap = if req.mic_enabled {
        unsafe { WasapiCap::open(false) }
    } else {
        None
    };
    let has_audio = sys_cap.is_some() || mic_cap.is_some();

    let (writer, v_stream, a_stream_opt) =
        match create_sink_writer(&video_path, w, h, fps, bitrate, has_audio) {
            Ok(v) => v,
            Err(e) => {
                let _ = init_tx.send(Err(e.clone()));
                return Err(e);
            }
        };

    let mut dxgi = if target_hwnd.is_none() {
        unsafe { DxgiDup::new(w, h).ok() }
    } else {
        None
    };
    let gdi = match unsafe { GdiCapture::new(w, h) } {
        Ok(g) => g,
        Err(e) => {
            let _ = init_tx.send(Err(e.clone()));
            return Err(e);
        }
    };

    let _ = init_tx.send(Ok(()));

    let frame_dur_hns = (10_000_000i64) / (fps as i64);
    let frame_interval = Duration::from_nanos(1_000_000_000 / fps as u64);
    let mut frame_buf = vec![0u8; (w * h * 4) as usize];
    let mut active_us: u64 = 0;
    let mut last_tick = Instant::now();
    let mut prev_video_ts_hns: i64 = -1;
    let mut audio_ts_hns: i64 = 0;

    let mut cursor_samples: Vec<CursorSample> = Vec::with_capacity(2048);
    let mut clicks: Vec<ClickEvent> = Vec::with_capacity(256);
    let mut prev_l = false;
    let mut prev_r = false;
    let mut prev_m = false;
    let mut last_cursor_xy: (i32, i32) = (i32::MIN, i32::MIN);

    let mut sys_pcm: Vec<[f32; 2]> = Vec::new();
    let mut mic_pcm: Vec<[f32; 2]> = Vec::new();

    while !stop_flag.load(Ordering::Relaxed) {
        let now = Instant::now();
        let dt = now.saturating_duration_since(last_tick);
        last_tick = now;

        if paused_flag.load(Ordering::Relaxed) {
            // Drain audio buffers while paused so they don't backlog
            if let Some(ref s) = sys_cap {
                sys_pcm.clear();
                unsafe { s.drain_stereo_48k(&mut sys_pcm) };
            }
            if let Some(ref m) = mic_cap {
                mic_pcm.clear();
                unsafe { m.drain_stereo_48k(&mut mic_pcm) };
            }
            thread::sleep(Duration::from_millis(25));
            continue;
        }

        let dt_us = dt.as_micros() as u64;
        let cur_ts_hns = (active_us * 10) as i64;
        active_us += dt_us;
        let active_ms = active_us / 1000;
        let video_ts_hns = if cur_ts_hns <= prev_video_ts_hns {
            prev_video_ts_hns + 10_000
        } else {
            cur_ts_hns
        };
        let dur_hns = if prev_video_ts_hns < 0 {
            frame_dur_hns
        } else {
            (video_ts_hns - prev_video_ts_hns).max(frame_dur_hns)
        };
        prev_video_ts_hns = video_ts_hns;

        // 1. Capture video frame
        let mut grabbed_dxgi = false;
        if let Some(ref d) = dxgi {
            match unsafe { d.grab(&mut frame_buf) } {
                Ok(_) => grabbed_dxgi = true,
                Err(e) if e.code() == DXGI_ERROR_ACCESS_LOST => {
                    dxgi = None;
                }
                Err(_) => {
                    dxgi = None;
                }
            }
        }
        if !grabbed_dxgi {
            let (cur_ox, cur_oy, _, _) = capture_bounds(target_hwnd);
            unsafe { gdi.grab(target_hwnd, cur_ox, cur_oy, &mut frame_buf) };
        }

        let _ = write_video_sample(&writer, v_stream, &frame_buf, video_ts_hns, dur_hns);

        // 2. Capture & mix audio
        if let Some(a_stream) = a_stream_opt {
            sys_pcm.clear();
            mic_pcm.clear();
            if let Some(ref s) = sys_cap {
                unsafe { s.drain_stereo_48k(&mut sys_pcm) };
            }
            if let Some(ref m) = mic_cap {
                unsafe { m.drain_stereo_48k(&mut mic_pcm) };
            }
            let n = sys_pcm.len().max(mic_pcm.len());
            if n > 0 {
                let mut mixed = Vec::with_capacity(n * 2);
                for i in 0..n {
                    let s_lr = sys_pcm.get(i).copied().unwrap_or([0.0, 0.0]);
                    let m_lr = mic_pcm.get(i).copied().unwrap_or([0.0, 0.0]);
                    let l = ((s_lr[0] + m_lr[0]).clamp(-1.0, 1.0) * 32767.0) as i16;
                    let r = ((s_lr[1] + m_lr[1]).clamp(-1.0, 1.0) * 32767.0) as i16;
                    mixed.push(l);
                    mixed.push(r);
                }
                let _ = write_audio_sample(&writer, a_stream, &mixed, audio_ts_hns);
                audio_ts_hns += (n as i64 * 10_000_000) / 48_000;
            }
        }

        // 3. Record cursor & click telemetry
        let mut pt = POINT::default();
        if unsafe { GetCursorPos(&mut pt) }.is_ok() {
            let rx = pt.x - ox;
            let ry = pt.y - oy;
            let nx = (rx as f32 / w as f32).clamp(0.0, 1.0);
            let ny = (ry as f32 / h as f32).clamp(0.0, 1.0);

            if (rx, ry) != last_cursor_xy {
                last_cursor_xy = (rx, ry);
                cursor_samples.push(CursorSample {
                    t_ms: active_ms,
                    x: rx,
                    y: ry,
                    norm_x: nx,
                    norm_y: ny,
                });
            }

            let l_down = unsafe { (GetAsyncKeyState(VK_LBUTTON as i32) as u16 & 0x8000) != 0 };
            let r_down = unsafe { (GetAsyncKeyState(VK_RBUTTON as i32) as u16 & 0x8000) != 0 };
            let m_down = unsafe { (GetAsyncKeyState(VK_MBUTTON as i32) as u16 & 0x8000) != 0 };

            if l_down != prev_l {
                clicks.push(ClickEvent { t_ms: active_ms, x: rx, y: ry, norm_x: nx, norm_y: ny, button: "left", pressed: l_down });
                prev_l = l_down;
            }
            if r_down != prev_r {
                clicks.push(ClickEvent { t_ms: active_ms, x: rx, y: ry, norm_x: nx, norm_y: ny, button: "right", pressed: r_down });
                prev_r = r_down;
            }
            if m_down != prev_m {
                clicks.push(ClickEvent { t_ms: active_ms, x: rx, y: ry, norm_x: nx, norm_y: ny, button: "middle", pressed: m_down });
                prev_m = m_down;
            }
        }

        let elapsed_iter = now.elapsed();
        if elapsed_iter < frame_interval {
            thread::sleep(frame_interval - elapsed_iter);
        }
    }

    unsafe {
        let _ = writer.Finalize();
    }

    let duration_ms = active_us / 1000;
    let ev = RecordingEventsFile {
        version: 1,
        video_path: video_path.clone(),
        source: req.source,
        width: w,
        height: h,
        fps,
        duration_ms,
        cursor: cursor_samples,
        clicks,
    };
    if let Ok(json) = serde_json::to_string(&ev) {
        if let Ok(mut f) = File::create(&events_path) {
            let _ = f.write_all(json.as_bytes());
        }
    }

    Ok(RecStopResult {
        video_path,
        events_path,
        duration_ms,
        width: w,
        height: h,
        fps,
    })
}
