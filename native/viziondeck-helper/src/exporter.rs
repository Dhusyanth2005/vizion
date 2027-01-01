use serde::Deserialize;
use std::fs;
use std::io::Write;
use std::path::Path;
use std::sync::{Arc, Mutex};

use windows::core::HSTRING;
use windows::Win32::Media::MediaFoundation::{
    IMFMediaBuffer, IMFSample, IMFSinkWriter, IMFSourceReader, MFAudioFormat_AAC,
    MFAudioFormat_PCM, MFCreateAttributes, MFCreateMemoryBuffer, MFCreateMediaType,
    MFCreateSample, MFCreateSinkWriterFromURL, MFCreateSourceReaderFromURL, MFMediaType_Audio,
    MFMediaType_Video, MFShutdown, MFStartup, MFVideoFormat_H264, MFVideoFormat_RGB32,
    MFVideoInterlace_Progressive, MFSTARTUP_FULL, MF_MT_AUDIO_AVG_BYTES_PER_SECOND,
    MF_MT_AUDIO_BITS_PER_SAMPLE, MF_MT_AUDIO_BLOCK_ALIGNMENT, MF_MT_AUDIO_NUM_CHANNELS,
    MF_MT_AUDIO_SAMPLES_PER_SECOND, MF_MT_AVG_BITRATE, MF_MT_DEFAULT_STRIDE,
    MF_MT_FRAME_RATE, MF_MT_FRAME_SIZE, MF_MT_INTERLACE_MODE, MF_MT_MAJOR_TYPE,
    MF_MT_PIXEL_ASPECT_RATIO, MF_MT_SUBTYPE, MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS,
    MF_SOURCE_READER_ANY_STREAM, MF_SOURCE_READER_ENABLE_VIDEO_PROCESSING,
    MF_SOURCE_READER_FIRST_AUDIO_STREAM, MF_SOURCE_READER_FIRST_VIDEO_STREAM, MF_VERSION,
};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoomWaypoint {
    pub t_ms: f64,
    pub x: f64,
    pub y: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoomBlock {
    pub start_ms: f64,
    pub end_ms: f64,
    pub target_x: f64,
    pub target_y: f64,
    pub scale: f64,
    #[serde(default)]
    pub waypoints: Vec<ZoomWaypoint>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportProject {
    pub aspect: String,
    pub bg_id: String,
    pub padding: f64,
    pub corner_radius: f64,
    pub shadow: f64,
    pub speed: f64,
    pub trim_start_ms: f64,
    pub trim_end_ms: f64,
    pub show_cursor: bool,
    #[serde(default)]
    pub follow_cursor: bool,
    pub cursor_smooth: f64,
    pub zooms: Vec<ZoomBlock>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecExportReq {
    pub video_path: String,
    pub events_path: Option<String>,
    pub out_path: String,
    pub project: ExportProject,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CursorSample {
    t_ms: f64,
    norm_x: f64,
    norm_y: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ClickEvent {
    t_ms: f64,
    pressed: bool,
}

#[allow(dead_code)]
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EventsFile {
    width: Option<u32>,
    height: Option<u32>,
    fps: Option<u32>,
    duration_ms: Option<f64>,
    #[serde(default)]
    cursor: Vec<CursorSample>,
    #[serde(default)]
    clicks: Vec<ClickEvent>,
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

fn bg_stops(bg_id: &str) -> ([u8; 3], [u8; 3]) {
    match bg_id {
        "sunset" => ([0xff, 0x5f, 0x6d], [0xff, 0xc3, 0x71]),
        "ocean" => ([0x21, 0x93, 0xb0], [0x6d, 0xd5, 0xed]),
        "midnight" => ([0x1e, 0x1b, 0x4b], [0x31, 0x2e, 0x81]),
        "emerald" => ([0x13, 0x4e, 0x5e], [0x71, 0xb2, 0x80]),
        "obsidian" => ([0x11, 0x11, 0x16], [0x11, 0x11, 0x16]),
        _ => ([0x00, 0x00, 0x00], [0x00, 0x00, 0x00]),
    }
}

fn sample_smoothed_cursor(samples: &[CursorSample], t_ms: f64, smooth: f64) -> (f64, f64) {
    if samples.is_empty() {
        return (0.5, 0.5);
    }
    let idx_hi = samples.partition_point(|c| c.t_ms <= t_ms);
    let idx_lo = idx_hi.saturating_sub(1);
    let a = &samples[idx_lo];
    let b = &samples[idx_hi.min(samples.len() - 1)];
    let dt_seg = b.t_ms - a.t_ms;
    let frac = if dt_seg > 0.0 {
        ((t_ms - a.t_ms) / dt_seg).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let raw_x = a.norm_x + (b.norm_x - a.norm_x) * frac;
    let raw_y = a.norm_y + (b.norm_y - a.norm_y) * frac;

    if smooth <= 0.01 {
        return (raw_x, raw_y);
    }

    let sigma = smooth * 180.0;
    let half_win = sigma * 2.2;
    let min_t = t_ms - half_win;
    let max_t = t_ms + half_win;
    let start = samples.partition_point(|c| c.t_ms < min_t);

    let mut w_sum = 1.0;
    let mut x_sum = raw_x;
    let mut y_sum = raw_y;
    let inv_two_sig_sq = 1.0 / (2.0 * sigma * sigma);

    for s in &samples[start..] {
        if s.t_ms > max_t {
            break;
        }
        let dt = s.t_ms - t_ms;
        let w = (-(dt * dt) * inv_two_sig_sq).exp();
        w_sum += w;
        x_sum += s.norm_x * w;
        y_sum += s.norm_y * w;
    }

    (
        (x_sum / w_sum).clamp(0.0, 1.0),
        (y_sum / w_sum).clamp(0.0, 1.0),
    )
}

fn ease_in_out_cubic(t: f64) -> f64 {
    let x = t.clamp(0.0, 1.0);
    if x < 0.5 {
        4.0 * x * x * x
    } else {
        1.0 - (-2.0 * x + 2.0).powi(3) / 2.0
    }
}

fn inside_round_rect(px: f64, py: f64, rx: f64, ry: f64, rw: f64, rh: f64, r: f64) -> bool {
    if px < rx || px >= rx + rw || py < ry || py >= ry + rh {
        return false;
    }
    if r <= 0.5 {
        return true;
    }
    let lx = px - rx;
    let ly = py - ry;
    if lx < r && ly < r {
        let dx = r - lx;
        let dy = r - ly;
        return dx * dx + dy * dy <= r * r;
    }
    if lx > rw - r && ly < r {
        let dx = lx - (rw - r);
        let dy = r - ly;
        return dx * dx + dy * dy <= r * r;
    }
    if lx < r && ly > rh - r {
        let dx = r - lx;
        let dy = ly - (rh - r);
        return dx * dx + dy * dy <= r * r;
    }
    if lx > rw - r && ly > rh - r {
        let dx = lx - (rw - r);
        let dy = ly - (rh - r);
        return dx * dx + dy * dy <= r * r;
    }
    true
}

fn build_bg_template(
    cw: u32,
    ch: u32,
    bg_id: &str,
    dx: f64,
    dy: f64,
    dw: f64,
    dh: f64,
    r: f64,
    shadow: f64,
) -> (Vec<u8>, Vec<u8>) {
    let (c0, c1) = bg_stops(bg_id);
    let mut bg = vec![0u8; (cw * ch * 4) as usize];
    let mut mask = vec![0u8; (cw * ch) as usize];

    for y in 0..ch {
        for x in 0..cw {
            let t = ((x as f64 / cw as f64) + (y as f64 / ch as f64)) * 0.5;
            let mut rr = c0[0] as f64 + (c1[0] as f64 - c0[0] as f64) * t;
            let mut gg = c0[1] as f64 + (c1[1] as f64 - c0[1] as f64) * t;
            let mut bb = c0[2] as f64 + (c1[2] as f64 - c0[2] as f64) * t;

            let in_rect = inside_round_rect(x as f64 + 0.5, y as f64 + 0.5, dx, dy, dw, dh, r);
            if in_rect {
                mask[(y * cw + x) as usize] = 1;
            } else if shadow > 0.5 {
                let sy = dy + shadow * 0.25;
                let cx = (x as f64).clamp(dx, dx + dw);
                let cy = (y as f64).clamp(sy, sy + dh);
                let dist = ((x as f64 - cx).powi(2) + (y as f64 - cy).powi(2)).sqrt();
                let blur = shadow * 1.1;
                if dist < blur {
                    let a = (1.0 - dist / blur).powi(2) * 0.55;
                    rr *= 1.0 - a;
                    gg *= 1.0 - a;
                    bb *= 1.0 - a;
                }
            }

            let idx = ((y * cw + x) * 4) as usize;
            bg[idx] = bb as u8;
            bg[idx + 1] = gg as u8;
            bg[idx + 2] = rr as u8;
            bg[idx + 3] = 255;
        }
    }
    (bg, mask)
}

fn draw_cursor_arrow(buf: &mut [u8], cw: u32, ch: u32, cx: i32, cy: i32) {
    // Crisp 12x18 arrow polygon scanline
    let pts: &[(f64, f64)] = &[
        (0.0, 0.0),
        (0.0, 18.0),
        (4.5, 13.5),
        (8.5, 20.0),
        (11.0, 18.8),
        (7.0, 12.2),
        (13.0, 12.2),
    ];
    for py in -1..22 {
        let yy = cy + py;
        if yy < 0 || yy >= ch as i32 {
            continue;
        }
        for px in -1..15 {
            let xx = cx + px;
            if xx < 0 || xx >= cw as i32 {
                continue;
            }
            let x = px as f64 + 0.5;
            let y = py as f64 + 0.5;
            let mut inside = false;
            let mut j = pts.len() - 1;
            for i in 0..pts.len() {
                let (xi, yi) = pts[i];
                let (xj, yj) = pts[j];
                if ((yi > y) != (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi + 1e-9) + xi) {
                    inside = !inside;
                }
                j = i;
            }
            if inside {
                let idx = ((yy as u32 * cw + xx as u32) * 4) as usize;
                buf[idx] = 255;
                buf[idx + 1] = 255;
                buf[idx + 2] = 255;
                buf[idx + 3] = 255;
            }
        }
    }
}

fn draw_ring(buf: &mut [u8], cw: u32, ch: u32, cx: f64, cy: f64, radius: f64, alpha: f64) {
    let r_outer = radius + 1.5;
    let r_inner = (radius - 1.5).max(0.0);
    let min_x = (cx - r_outer - 1.0).floor().max(0.0) as u32;
    let max_x = (cx + r_outer + 1.0).ceil().min((cw - 1) as f64) as u32;
    let min_y = (cy - r_outer - 1.0).floor().max(0.0) as u32;
    let max_y = (cy + r_outer + 1.0).ceil().min((ch - 1) as f64) as u32;
    for y in min_y..=max_y {
        for x in min_x..=max_x {
            let d = ((x as f64 - cx).powi(2) + (y as f64 - cy).powi(2)).sqrt();
            if d >= r_inner && d <= r_outer {
                let idx = ((y * cw + x) * 4) as usize;
                buf[idx] = ((buf[idx] as f64) * (1.0 - alpha) + 58.0 * alpha) as u8;
                buf[idx + 1] = ((buf[idx + 1] as f64) * (1.0 - alpha) + 69.0 * alpha) as u8;
                buf[idx + 2] = ((buf[idx + 2] as f64) * (1.0 - alpha) + 255.0 * alpha) as u8;
            }
        }
    }
}

pub fn export_mp4(req_json: &str, stdout_arc: &Arc<Mutex<std::io::Stdout>>) -> String {
    let req: RecExportReq = match serde_json::from_str(req_json) {
        Ok(r) => r,
        Err(e) => return format!("err:bad_json:{e}"),
    };

    if let Some(parent) = Path::new(&req.out_path).parent() {
        let _ = fs::create_dir_all(parent);
    }

    let events: Option<EventsFile> = req
        .events_path
        .as_deref()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok());

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
    let _com_guard = ComGuard;

    unsafe {
        if let Err(e) = MFStartup(MF_VERSION, MFSTARTUP_FULL) {
            return format!("err:mf_start:{e}");
        }
    }
    let _mf_guard = MfGuard;

    let res = unsafe { run_export(&req, events.as_ref(), stdout_arc) };
    match res {
        Ok(out_path) => serde_json::json!({ "ok": true, "outPath": out_path }).to_string(),
        Err(e) => format!("err:{e}"),
    }
}

unsafe fn run_export(
    req: &RecExportReq,
    events: Option<&EventsFile>,
    stdout_arc: &Arc<Mutex<std::io::Stdout>>,
) -> Result<String, String> {
    let mut r_attrs = None;
    MFCreateAttributes(&mut r_attrs, 1).map_err(|e| format!("r_attrs:{e}"))?;
    let r_attrs = r_attrs.unwrap();
    let _ = r_attrs.SetUINT32(&MF_SOURCE_READER_ENABLE_VIDEO_PROCESSING, 1);

    let reader: IMFSourceReader =
        MFCreateSourceReaderFromURL(&HSTRING::from(&req.video_path), &r_attrs)
            .map_err(|e| format!("open_src:{e}"))?;

    // Request RGB32 video from source reader
    let v_req = MFCreateMediaType().map_err(|e| e.to_string())?;
    v_req.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video).map_err(|e| e.to_string())?;
    v_req.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_RGB32).map_err(|e| e.to_string())?;
    reader
        .SetCurrentMediaType(MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32, None, &v_req)
        .map_err(|e| format!("src_v_mt:{e}"))?;

    let cur_v_mt = reader
        .GetCurrentMediaType(MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32)
        .map_err(|e| format!("get_v_mt:{e}"))?;
    let packed_size = cur_v_mt.GetUINT64(&MF_MT_FRAME_SIZE).unwrap_or((1920u64 << 32) | 1080);
    let mut src_w = ((packed_size >> 32) as u32).max(1);
    let mut src_h = ((packed_size & 0xffff_ffff) as u32).max(1);
    let mut src_stride_i32 = cur_v_mt
        .GetUINT32(&MF_MT_DEFAULT_STRIDE)
        .map(|v| v as i32)
        .unwrap_or((src_w * 4) as i32);
    if src_stride_i32 == 0 {
        src_stride_i32 = (src_w * 4) as i32;
    }
    let fps = events.and_then(|e| e.fps).unwrap_or(30).clamp(15, 60);

    // Try enabling PCM audio from source reader (only if speed == 1.0)
    let mut has_src_audio = false;
    if (req.project.speed - 1.0).abs() < 0.05 {
        if let Ok(a_req) = MFCreateMediaType() {
            let ok = a_req.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio).is_ok()
                && a_req.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_PCM).is_ok()
                && a_req.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16).is_ok()
                && a_req.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, 48_000).is_ok()
                && a_req.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, 2).is_ok();
            if ok
                && reader
                    .SetCurrentMediaType(MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32, None, &a_req)
                    .is_ok()
            {
                has_src_audio = true;
            }
        }
    }

    if !has_src_audio {
        let _ = reader.SetStreamSelection(MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32, false);
    }

    let mut video_idx: u32 = 0;
    let mut audio_idx: u32 = 1;
    for i in 0..4u32 {
        if let Ok(mt) = reader.GetCurrentMediaType(i) {
            if let Ok(maj) = mt.GetGUID(&MF_MT_MAJOR_TYPE) {
                if maj == MFMediaType_Video {
                    video_idx = i;
                } else if maj == MFMediaType_Audio {
                    audio_idx = i;
                }
            }
        }
    }

    let (cw, ch): (u32, u32) = match req.project.aspect.as_str() {
        "1:1" => (1080, 1080),
        "9:16" => (1080, 1920),
        _ => (1920, 1080),
    };

    // Sink writer
    let mut w_attrs = None;
    MFCreateAttributes(&mut w_attrs, 1).map_err(|e| e.to_string())?;
    let w_attrs = w_attrs.unwrap();
    let _ = w_attrs.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1);

    let writer: IMFSinkWriter =
        MFCreateSinkWriterFromURL(&HSTRING::from(&req.out_path), None, &w_attrs)
            .map_err(|e| format!("sink_writer:{e}"))?;

    let v_out = MFCreateMediaType().map_err(|e| e.to_string())?;
    v_out.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video).map_err(|e| e.to_string())?;
    v_out.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_H264).map_err(|e| e.to_string())?;
    v_out.SetUINT32(&MF_MT_AVG_BITRATE, 12_000_000).map_err(|e| e.to_string())?;
    v_out.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32).map_err(|e| e.to_string())?;
    v_out.SetUINT64(&MF_MT_FRAME_SIZE, ((cw as u64) << 32) | (ch as u64)).map_err(|e| e.to_string())?;
    v_out.SetUINT64(&MF_MT_FRAME_RATE, ((fps as u64) << 32) | 1).map_err(|e| e.to_string())?;
    v_out.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, (1u64 << 32) | 1).map_err(|e| e.to_string())?;
    let v_stream = writer.AddStream(&v_out).map_err(|e| format!("v_add:{e}"))?;

    let v_in = MFCreateMediaType().map_err(|e| e.to_string())?;
    v_in.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video).map_err(|e| e.to_string())?;
    v_in.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_RGB32).map_err(|e| e.to_string())?;
    v_in.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32).map_err(|e| e.to_string())?;
    v_in.SetUINT32(&MF_MT_DEFAULT_STRIDE, cw * 4).map_err(|e| e.to_string())?;
    v_in.SetUINT64(&MF_MT_FRAME_SIZE, ((cw as u64) << 32) | (ch as u64)).map_err(|e| e.to_string())?;
    v_in.SetUINT64(&MF_MT_FRAME_RATE, ((fps as u64) << 32) | 1).map_err(|e| e.to_string())?;
    v_in.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, (1u64 << 32) | 1).map_err(|e| e.to_string())?;
    writer.SetInputMediaType(v_stream, &v_in, None).map_err(|e| format!("v_in:{e}"))?;

    let mut a_stream_opt = None;
    if has_src_audio {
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

    // Precompute background template & rounded rect geometry
    let scale_factor = cw as f64 / 1280.0;
    let pad = req.project.padding * scale_factor;
    let avail_w = (cw as f64 - pad * 2.0).max(100.0);
    let avail_h = (ch as f64 - pad * 2.0).max(100.0);
    let fit = (avail_w / src_w as f64).min(avail_h / src_h as f64);
    let dw = src_w as f64 * fit;
    let dh = src_h as f64 * fit;
    let dx = (cw as f64 - dw) * 0.5;
    let dy = (ch as f64 - dh) * 0.5;
    let r = (req.project.corner_radius * scale_factor).min(dw * 0.5).min(dh * 0.5);
    let shadow = req.project.shadow * scale_factor;

    let (bg_tpl, mask) = build_bg_template(cw, ch, &req.project.bg_id, dx, dy, dw, dh, r, shadow);
    let mut comp_buf = vec![0u8; (cw * ch * 4) as usize];

    let trim_start_hns = (req.project.trim_start_ms * 10_000.0) as i64;
    let trim_end_hns = if req.project.trim_end_ms > 0.0 {
        (req.project.trim_end_ms * 10_000.0) as i64
    } else {
        i64::MAX
    };
    let total_ms = (req.project.trim_end_ms - req.project.trim_start_ms)
        .max(events.and_then(|e| e.duration_ms).unwrap_or(1000.0))
        .max(1.0);
    let speed = req.project.speed.clamp(0.5, 4.0);

    let mut last_pct: i32 = -1;

    let min_x = dx.floor().max(0.0) as u32;
    let max_x = (dx + dw).ceil().min(cw as f64) as u32;
    let min_y = dy.floor().max(0.0) as u32;
    let max_y = (dy + dh).ceil().min(ch as f64) as u32;

    let mut frames_written: u64 = 0;
    let mut last_read_err = String::new();
    let mut dbg_info = String::new();

    loop {
        let mut actual_idx: u32 = 0;
        let mut flags: u32 = 0;
        let mut ts_hns: i64 = 0;
        let mut sample_opt: Option<IMFSample> = None;

        let stream_req = if has_src_audio {
            MF_SOURCE_READER_ANY_STREAM.0 as u32
        } else {
            MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32
        };
        let hr = reader.ReadSample(
            stream_req,
            0,
            Some(&mut actual_idx),
            Some(&mut flags),
            Some(&mut ts_hns),
            Some(&mut sample_opt),
        );
        if let Err(e) = hr {
            last_read_err = format!("{e}");
            break;
        }
        dbg_info = format!(
            "idx={actual_idx} flags={flags} ts={ts_hns} has_s={} w={src_w} h={src_h} st={src_stride_i32}",
            sample_opt.is_some()
        );
        if (flags & 0x20) != 0 && (!has_src_audio || actual_idx == 0) {
            if let Ok(mt) = reader.GetCurrentMediaType(MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32) {
                if let Ok(ps) = mt.GetUINT64(&MF_MT_FRAME_SIZE) {
                    src_w = ((ps >> 32) as u32).max(1);
                    src_h = ((ps & 0xffff_ffff) as u32).max(1);
                }
                if let Ok(st) = mt.GetUINT32(&MF_MT_DEFAULT_STRIDE) {
                    if st != 0 {
                        src_stride_i32 = st as i32;
                    }
                }
            }
        }
        if (flags & 2) != 0 {
            // MF_SOURCE_READERF_ENDOFSTREAM
            break;
        }
        let Some(sample) = sample_opt else {
            continue;
        };
        if ts_hns < trim_start_hns {
            continue;
        }
        if ts_hns > trim_end_hns {
            break;
        }

        let out_ts = ((ts_hns - trim_start_hns) as f64 / speed) as i64;

        if has_src_audio && actual_idx == audio_idx {
            // Audio sample passthrough
            if let Some(a_stream) = a_stream_opt {
                let _ = sample.SetSampleTime(out_ts);
                let _ = writer.WriteSample(a_stream, &sample);
            }
            continue;
        }

        if actual_idx != video_idx {
            continue;
        }

        let t_ms = ts_hns as f64 / 10_000.0;
        let dur_hns = sample.GetSampleDuration().unwrap_or(10_000_000 / fps as i64);
        let out_dur = ((dur_hns as f64) / speed) as i64;

        let Ok(src_mf_buf) = sample.ConvertToContiguousBuffer() else {
            continue;
        };
        let mut src_ptr = std::ptr::null_mut();
        let mut cur_len: u32 = 0;
        if src_mf_buf.Lock(&mut src_ptr, None, Some(&mut cur_len)).is_err() {
            continue;
        }
        let src_slice = std::slice::from_raw_parts(src_ptr as *const u8, cur_len as usize);

        comp_buf.copy_from_slice(&bg_tpl);

        // Update smoothed cursor position at t_ms (used for Follow Cursor & cursor overlay)
        let mut has_cursor = false;
        let mut cur_cx = 0.5;
        let mut cur_cy = 0.5;
        if let Some(ev) = events {
            if !ev.cursor.is_empty() {
                let (sx, sy) = sample_smoothed_cursor(&ev.cursor, t_ms, req.project.cursor_smooth);
                cur_cx = sx;
                cur_cy = sy;
                has_cursor = true;
            }
        }

        // Compute active zoom
        let mut zoom_scale = 1.0;
        let mut focus_x = 0.5;
        let mut focus_y = 0.5;
        let ramp_ms = 520.0;
        for z in &req.project.zooms {
            if t_ms >= z.start_ms && t_ms <= z.end_ms {
                let in_t = ((t_ms - z.start_ms) / ramp_ms).min(1.0);
                let out_t = ((z.end_ms - t_ms) / ramp_ms).min(1.0);
                let w = ease_in_out_cubic(in_t.min(out_t));
                let s = 1.0 + (z.scale - 1.0) * w;
                if s > zoom_scale {
                    zoom_scale = s;
                    if req.project.follow_cursor && has_cursor {
                        focus_x = cur_cx;
                        focus_y = cur_cy;
                    } else if !z.waypoints.is_empty() {
                        let mut fx = z.waypoints[0].x;
                        let mut fy = z.waypoints[0].y;
                        for w in z.waypoints.iter().skip(1) {
                            let p = ease_in_out_cubic((t_ms - w.t_ms) / 480.0);
                            fx = fx + (w.x - fx) * p;
                            fy = fy + (w.y - fy) * p;
                        }
                        focus_x = fx;
                        focus_y = fy;
                    } else {
                        focus_x = z.target_x;
                        focus_y = z.target_y;
                    }
                }
            }
        }

        let half = 0.5 / zoom_scale;
        let cam_x = focus_x.clamp(half, 1.0 - half);
        let cam_y = focus_y.clamp(half, 1.0 - half);

        let src_stride_abs = src_stride_i32.unsigned_abs().max(src_w * 4) as usize;
        let bottom_up = src_stride_i32 < 0;
        let avail_h = (src_slice.len() / src_stride_abs).min(src_h as usize);
        if avail_h > 0 {
            for y in min_y..max_y {
                let norm_v = (y as f64 - dy) / dh;
                let zoomed_v = cam_y + (norm_v - 0.5) / zoom_scale;
                let sy_raw = ((zoomed_v * src_h as f64) as i32).clamp(0, avail_h as i32 - 1) as usize;
                let sy = if bottom_up { avail_h - 1 - sy_raw } else { sy_raw };
                let row_off = (y * cw) as usize;
                let src_row = sy * src_stride_abs;

                for x in min_x..max_x {
                    if mask[row_off + x as usize] == 0 {
                        continue;
                    }
                    let norm_u = (x as f64 - dx) / dw;
                    let zoomed_u = cam_x + (norm_u - 0.5) / zoom_scale;
                    let sx = ((zoomed_u * src_w as f64) as i32).clamp(0, src_w as i32 - 1) as usize;
                    let s_idx = src_row + sx * 4;
                    if s_idx + 3 < src_slice.len() {
                        let d_idx = (row_off + x as usize) * 4;
                        comp_buf[d_idx] = src_slice[s_idx];
                        comp_buf[d_idx + 1] = src_slice[s_idx + 1];
                        comp_buf[d_idx + 2] = src_slice[s_idx + 2];
                        comp_buf[d_idx + 3] = 255;
                    }
                }
            }
        }
        let _ = src_mf_buf.Unlock();

        // Draw smoothed cursor & click ripple
        if req.project.show_cursor && has_cursor {
            if let Some(ev) = events {
                let vx = (cur_cx - (cam_x - half)) * zoom_scale;
                let vy = (cur_cy - (cam_y - half)) * zoom_scale;
                if vx >= 0.0 && vx <= 1.0 && vy >= 0.0 && vy <= 1.0 {
                    let cx_px = dx + dw * vx;
                    let cy_px = dy + dh * vy;
                    if let Some(cl) = ev.clicks.iter().find(|c| c.pressed && t_ms >= c.t_ms && t_ms - c.t_ms <= 280.0) {
                        let p = (t_ms - cl.t_ms) / 280.0;
                        draw_ring(&mut comp_buf, cw, ch, cx_px, cy_px, 8.0 + p * 22.0, 1.0 - p);
                    }
                    draw_cursor_arrow(&mut comp_buf, cw, ch, cx_px as i32, cy_px as i32);
                }
            }
        }

        // Write composited frame
        let out_buf: IMFMediaBuffer = MFCreateMemoryBuffer(comp_buf.len() as u32).map_err(|e| e.to_string())?;
        let mut dst_ptr = std::ptr::null_mut();
        out_buf.Lock(&mut dst_ptr, None, None).map_err(|e| e.to_string())?;
        std::ptr::copy_nonoverlapping(comp_buf.as_ptr(), dst_ptr, comp_buf.len());
        out_buf.Unlock().map_err(|e| e.to_string())?;
        out_buf.SetCurrentLength(comp_buf.len() as u32).map_err(|e| e.to_string())?;

        let out_sample = MFCreateSample().map_err(|e| e.to_string())?;
        out_sample.AddBuffer(&out_buf).map_err(|e| e.to_string())?;
        out_sample.SetSampleTime(out_ts).map_err(|e| e.to_string())?;
        out_sample.SetSampleDuration(out_dur).map_err(|e| e.to_string())?;
        writer.WriteSample(v_stream, &out_sample).map_err(|e| format!("write_v:{e}"))?;
        frames_written += 1;

        let pct = (((t_ms - req.project.trim_start_ms) / total_ms) * 100.0).clamp(0.0, 99.0) as i32;
        if pct != last_pct && (pct % 2 == 0 || pct == 99) {
            last_pct = pct;
            if let Ok(mut out) = stdout_arc.lock() {
                let _ = writeln!(out, "REC_EXPORT:{pct}");
                let _ = out.flush();
            }
        }
    }

    if frames_written == 0 {
        return Err(format!("no_frames_written ({last_read_err}; {dbg_info})"));
    }

    writer.Finalize().map_err(|e| format!("finalize:{e}"))?;
    if let Ok(mut out) = stdout_arc.lock() {
        let _ = writeln!(out, "REC_EXPORT:100");
        let _ = out.flush();
    }
    Ok(req.out_path.clone())
}
