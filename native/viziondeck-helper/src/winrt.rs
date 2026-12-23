use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::io::{self, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use windows::core::HSTRING;
use windows::Devices::Radios::{Radio, RadioKind, RadioState};
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession,
    GlobalSystemMediaTransportControlsSessionManager,
    GlobalSystemMediaTransportControlsSessionMediaProperties,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus,
};
use windows::Storage::Streams::DataReader;
use windows::UI::Notifications::Management::{
    UserNotificationListener, UserNotificationListenerAccessStatus,
};
use windows::UI::Notifications::NotificationKinds;

const SEP: &str = "~~SEP~~";

#[derive(Serialize)]
struct NotifPayload {
    id: u32,
    app: String,
    title: String,
    body: String,
}

fn read_thumb_b64(props: &GlobalSystemMediaTransportControlsSessionMediaProperties) -> String {
    let thumb_ref = match props.Thumbnail() {
        Ok(r) => r,
        Err(_) => return String::new(),
    };
    let stream = match thumb_ref.OpenReadAsync().and_then(|op| op.get()) {
        Ok(s) => s,
        Err(_) => return String::new(),
    };
    let size = match stream.Size() {
        Ok(sz) if sz > 0 && sz < 8 * 1024 * 1024 => sz as u32,
        _ => return String::new(),
    };
    let reader = match DataReader::CreateDataReader(&stream) {
        Ok(r) => r,
        Err(_) => return String::new(),
    };
    let loaded = match reader.LoadAsync(size).and_then(|op| op.get()) {
        Ok(n) if n > 0 => n,
        _ => return String::new(),
    };
    let mut bytes = vec![0u8; loaded as usize];
    if reader.ReadBytes(&mut bytes).is_err() {
        return String::new();
    }
    B64.encode(&bytes)
}

fn get_bt_radio_state() -> Option<RadioState> {
    let op = Radio::GetRadiosAsync().ok()?;
    let radios = op.get().ok()?;
    for r in radios {
        if let Ok(kind) = r.Kind() {
            if kind == RadioKind::Bluetooth {
                return r.State().ok();
            }
        }
    }
    None
}

fn pause_playing_media(mgr: &GlobalSystemMediaTransportControlsSessionManager) -> bool {
    let mut did_pause = false;
    if let Ok(sessions) = mgr.GetSessions() {
        for s in sessions {
            if let Ok(pb) = s.GetPlaybackInfo() {
                if let Ok(status) = pb.PlaybackStatus() {
                    if status == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing {
                        if s.TryPauseAsync()
                            .and_then(|op| op.get())
                            .unwrap_or(false)
                        {
                            did_pause = true;
                        }
                    }
                }
            }
        }
    }
    did_pause
}

pub fn spawn_winrt_watcher(running: Arc<AtomicBool>, stdout: Arc<Mutex<io::Stdout>>) {
    thread::spawn(move || {
        // Initialize SMTC manager
        let mgr = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
            .and_then(|op| op.get())
            .ok();

        // Initialize Notification Listener (gracefully skip if denied/unavailable)
        let listener = UserNotificationListener::Current().ok();
        let notif_allowed = listener
            .as_ref()
            .and_then(|l| l.RequestAccessAsync().and_then(|op| op.get()).ok())
            .map(|st| st == UserNotificationListenerAccessStatus::Allowed)
            .unwrap_or(false);

        let mut last_bt: Option<RadioState> = None;
        let mut bt_on_until: Option<Instant> = None;
        let mut thumb_cache: HashMap<String, String> = HashMap::new();
        let mut notif_seen: HashSet<u32> = HashSet::new();
        let toast_generic = HSTRING::from("ToastGeneric");
        let mut tick: u64 = 0;

        // Seed existing notifications so we don't replay old history on startup
        if notif_allowed {
            if let Some(ref l) = listener {
                if let Ok(list) = l
                    .GetNotificationsAsync(NotificationKinds::Toast)
                    .and_then(|op| op.get())
                {
                    for n in list {
                        if let Ok(id) = n.Id() {
                            notif_seen.insert(id);
                        }
                    }
                }
            }
        }

        while running.load(Ordering::SeqCst) {
            // Check Bluetooth radio transitions (~every 900ms)
            if tick % 2 == 0 {
                if let Some(bt) = get_bt_radio_state() {
                    if let Some(prev) = last_bt {
                        if bt != prev {
                            if bt == RadioState::On {
                                bt_on_until = Some(Instant::now() + Duration::from_secs(12));
                            }
                            if let Some(ref m) = mgr {
                                if pause_playing_media(m) {
                                    if let Ok(mut out) = stdout.lock() {
                                        let _ = writeln!(out, "BT:PAUSED");
                                        let _ = out.flush();
                                    }
                                }
                            }
                        }
                    }
                    last_bt = Some(bt);
                }
            }

            let _ = bt_on_until;

            // Media + Notifications (~every 1350ms)
            if tick % 3 == 0 {
                if let Some(ref m) = mgr {
                    let mut best: Option<(
                        String,
                        String,
                        String,
                        bool,
                        GlobalSystemMediaTransportControlsSession,
                        GlobalSystemMediaTransportControlsSessionMediaProperties,
                    )> = None;

                    let mut ordered: Vec<GlobalSystemMediaTransportControlsSession> = Vec::new();
                    let curr_id = m
                        .GetCurrentSession()
                        .ok()
                        .inspect(|c| ordered.push(c.clone()))
                        .and_then(|c| c.SourceAppUserModelId().ok());
                    if let Ok(sessions) = m.GetSessions() {
                        for s in sessions {
                            if let Some(ref cid) = curr_id {
                                if s.SourceAppUserModelId().ok().as_ref() == Some(cid) {
                                    continue;
                                }
                            }
                            ordered.push(s);
                        }
                    }

                    for s in ordered {
                        let is_playing = s
                            .GetPlaybackInfo()
                            .and_then(|pb| pb.PlaybackStatus())
                            .map(|st| {
                                st == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing
                            })
                            .unwrap_or(false);
                        let props = match s.TryGetMediaPropertiesAsync().and_then(|op| op.get()) {
                            Ok(p) => p,
                            Err(_) => continue,
                        };
                        let title = props
                            .Title()
                            .map(|h| h.to_string().trim().to_string())
                            .unwrap_or_default();
                        if title.is_empty() {
                            continue;
                        }
                        let artist = props
                            .Artist()
                            .map(|h| h.to_string().trim().to_string())
                            .unwrap_or_default();
                        let album = props
                            .AlbumTitle()
                            .map(|h| h.to_string().trim().to_string())
                            .unwrap_or_default();
                        if is_playing {
                            best = Some((title, artist, album, true, s, props));
                            break;
                        }
                        if best.is_none() {
                            best = Some((title, artist, album, false, s, props));
                        }
                    }

                    let line = if let Some((title, artist, album, playing, session, props)) = best {
                        let mut dur: i64 = 0;
                        let mut pos: i64 = 0;
                        if let Ok(tl) = session.GetTimelineProperties() {
                            if let Ok(end) = tl.EndTime() {
                                dur = (end.Duration / 10_000_000).max(0);
                            }
                            if let Ok(p) = tl.Position() {
                                pos = (p.Duration / 10_000_000).max(0);
                            }
                        }
                        let tk = format!("{}|{}", title.to_lowercase(), artist.to_lowercase());
                        let art = if let Some(cached) = thumb_cache.get(&tk) {
                            cached.clone()
                        } else {
                            let fetched = read_thumb_b64(&props);
                            if !fetched.is_empty() {
                                if thumb_cache.len() > 30 {
                                    thumb_cache.clear();
                                }
                                thumb_cache.insert(tk, fetched.clone());
                            }
                            fetched
                        };
                        let safe_t = title.replace(SEP, " ");
                        let safe_a = artist.replace(SEP, " ");
                        let safe_al = album.replace(SEP, " ");
                        format!(
                            "MEDIA:{safe_t}{SEP}{safe_a}{SEP}{safe_al}{SEP}{playing}{SEP}{dur}{SEP}{pos}{SEP}{art}"
                        )
                    } else {
                        "MEDIA:NULL".to_string()
                    };

                    if let Ok(mut out) = stdout.lock() {
                        let _ = writeln!(out, "{line}");
                        let _ = out.flush();
                    }
                }

                if notif_allowed {
                    if let Some(ref l) = listener {
                        if let Ok(list) = l
                            .GetNotificationsAsync(NotificationKinds::Toast)
                            .and_then(|op| op.get())
                        {
                            for n in list {
                                let id = match n.Id() {
                                    Ok(i) => i,
                                    Err(_) => continue,
                                };
                                if !notif_seen.insert(id) {
                                    continue;
                                }
                                let app_name = n
                                    .AppInfo()
                                    .and_then(|ai| ai.DisplayInfo())
                                    .and_then(|di| di.DisplayName())
                                    .map(|h| h.to_string())
                                    .unwrap_or_default();
                                let mut texts: Vec<String> = Vec::new();
                                if let Ok(notif) = n.Notification() {
                                    if let Ok(vis) = notif.Visual() {
                                        if let Ok(binding) = vis.GetBinding(&toast_generic) {
                                            if let Ok(els) = binding.GetTextElements() {
                                                for el in els {
                                                    if let Ok(txt) = el.Text() {
                                                        let s = txt.to_string().trim().to_string();
                                                        if !s.is_empty() {
                                                            texts.push(s);
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                                let title = texts
                                    .first()
                                    .cloned()
                                    .unwrap_or_else(|| app_name.clone());
                                let body = if texts.len() > 1 {
                                    texts[1..].join(" - ")
                                } else {
                                    String::new()
                                };
                                if title.is_empty() && body.is_empty() {
                                    continue;
                                }
                                let payload = NotifPayload {
                                    id,
                                    app: B64.encode(app_name.as_bytes()),
                                    title: B64.encode(title.as_bytes()),
                                    body: B64.encode(body.as_bytes()),
                                };
                                if let Ok(json) = serde_json::to_string(&payload) {
                                    if let Ok(mut out) = stdout.lock() {
                                        let _ = writeln!(out, "NOTIF:{json}");
                                        let _ = out.flush();
                                    }
                                }
                            }
                        }
                    }
                }
            }

            tick = tick.wrapping_add(1);
            thread::sleep(Duration::from_millis(450));
        }
    });
}
