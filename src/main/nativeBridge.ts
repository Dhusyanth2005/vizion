/**
 * nativeBridge.ts — Works WITHOUT the C++ addon.
 * All features use PowerShell + Electron APIs as fallback.
 */

import { execFile, spawn, spawnSync } from 'child_process'
import { app as electronApp, net, nativeImage } from 'electron'
import { writeFileSync, unlinkSync, readFileSync, existsSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

// ─── PS runner ───────────────────────────────────────────────────────────────

function runPS(script: string, timeoutMs = 10_000): Promise<string> {
  const tmp = join(tmpdir(), `viziondeck_${Date.now()}_${Math.random().toString(36).slice(2)}.ps1`)
  writeFileSync(tmp, `\uFEFF${script}`, 'utf8')
  return new Promise(resolve => {
    let out = ''
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmp],
      { windowsHide: true }
    )
    child.stdout?.on('data', (d: Buffer) => { out += d.toString('utf8') })
    const cleanup = () => { try { unlinkSync(tmp) } catch { } }
    child.on('close', () => { cleanup(); resolve(out.trim()) })
    child.on('error', () => { cleanup(); resolve('') })
    setTimeout(() => { try { child.kill() } catch { }; cleanup(); resolve(out.trim()) }, timeoutMs)
  })
}

function runPSSync(script: string, timeoutMs = 6_000): string {
  const tmp = join(tmpdir(), `viziondeck_s_${Date.now()}.ps1`)
  writeFileSync(tmp, `\uFEFF${script}`, 'utf8')
  try {
    const r = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmp],
      { encoding: 'utf8', timeout: timeoutMs, windowsHide: true }
    )
    return (r.stdout || '').trim()
  } finally {
    try { unlinkSync(tmp) } catch { }
  }
}

function spawnPSWatcher(
  tag: string,
  script: string,
  onLine: (line: string) => void | Promise<void>
): () => void {
  let stopped = false
  let child: ReturnType<typeof spawn> | null = null
  let tmpPath = ''
  let restartTimer: ReturnType<typeof setTimeout> | null = null

  const cleanupTmp = () => {
    if (tmpPath) {
      try { unlinkSync(tmpPath) } catch { }
      tmpPath = ''
    }
  }

  const start = () => {
    if (stopped) return
    tmpPath = join(tmpdir(), `viziondeck_${tag}_${Date.now()}_${Math.random().toString(36).slice(2)}.ps1`)
    writeFileSync(tmpPath, `\uFEFF${script}`, 'utf8')
    child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmpPath],
      { windowsHide: true }
    )
    let buf = ''
    child.stdout?.on('data', (d: Buffer) => {
      buf += d.toString('utf8')
      let idx: number
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).replace(/\r$/, '').trim()
        buf = buf.slice(idx + 1)
        if (line) void Promise.resolve(onLine(line)).catch(() => { })
      }
    })
    child.on('close', () => {
      cleanupTmp()
      child = null
      if (!stopped) restartTimer = setTimeout(start, 2000)
    })
    child.on('error', () => {
      cleanupTmp()
      child = null
      if (!stopped) restartTimer = setTimeout(start, 3000)
    })
  }

  start()

  return () => {
    stopped = true
    if (restartTimer) clearTimeout(restartTimer)
    try { child?.kill() } catch { }
    cleanupTmp()
  }
}

// ─── Persistent control worker (stdin-driven: zero process spawns per drag) ─

const CORE_AUDIO_VOL_CS = `
using System;
using System.Runtime.InteropServices;
[Guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), ComImport]
public class MMDevEnumVol {}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDevEnumVol { int N1(); [PreserveSig] int GetDefaultAudioEndpoint(int df, int r, out IMMDevVol d); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDevVol { [PreserveSig] int Activate(ref Guid iid, int cls, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAudioEndpointVol {
    int RegisterControlChangeNotify(IntPtr p);
    int UnregisterControlChangeNotify(IntPtr p);
    int GetChannelCount(out uint pnChannelCount);
    int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
    int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
    int GetMasterVolumeLevel(out float pfLevelDB);
    int GetMasterVolumeLevelScalar(out float pfLevel);
    int SetChannelVolumeLevel(uint nChannel, float fLevelDB, ref Guid pguidEventContext);
    int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, ref Guid pguidEventContext);
    int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
    int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
}
[Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAudioMeterVol { [PreserveSig] int GetPeakValue(out float pk); }
[Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9"), ComImport]
public class PolicyConfigClientCtrl {}
[Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IPolicyConfigCtrl {
    int GetMixFormat(string pszDeviceName, IntPtr ppFormat);
    int GetDeviceFormat(string pszDeviceName, int bDefault, IntPtr ppFormat);
    int ResetDeviceFormat(string pszDeviceName);
    int SetDeviceFormat(string pszDeviceName, IntPtr pEndpointFormat, IntPtr MixFormat);
    int GetProcessingPeriod(string pszDeviceName, int bDefault, IntPtr pmftDefaultPeriod, IntPtr pmftMinimumPeriod);
    int SetProcessingPeriod(string pszDeviceName, IntPtr pmftPeriod);
    int GetShareMode(string pszDeviceName, IntPtr pMode);
    int SetShareMode(string pszDeviceName, IntPtr mode);
    int GetPropertyValue(string pszDeviceName, int bFxStore, IntPtr key, IntPtr pv);
    int SetPropertyValue(string pszDeviceName, int bFxStore, IntPtr key, IntPtr pv);
    [PreserveSig] int SetDefaultEndpoint(string pszDeviceName, int role);
    [PreserveSig] int SetEndpointVisibility(string pszDeviceName, int bVisible);
}
public class CoreAudioVol {
    [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    private static IMMDevVol GetDev() {
        var e = (IMMDevEnumVol)(new MMDevEnumVol());
        IMMDevVol dev;
        if (e.GetDefaultAudioEndpoint(0, 1, out dev) != 0 || dev == null) return null;
        return dev;
    }
    private static IAudioEndpointVol GetEp(int flow) {
        var e = (IMMDevEnumVol)(new MMDevEnumVol());
        IMMDevVol dev;
        if (e.GetDefaultAudioEndpoint(flow, 1, out dev) != 0 || dev == null) return null;
        Guid iid = typeof(IAudioEndpointVol).GUID; object o;
        if (dev.Activate(ref iid, 23, IntPtr.Zero, out o) != 0 || o == null) return null;
        return o as IAudioEndpointVol;
    }
    private static IAudioEndpointVol GetEp() { return GetEp(0); }
    public static bool GetMicMute() {
        try {
            var ep = GetEp(1); if (ep == null) return false;
            bool muted = false; ep.GetMute(out muted);
            return muted;
        } catch { return false; }
    }
    public static void SetMicMute(bool mute) {
        try {
            var ep = GetEp(1); if (ep == null) return;
            Guid g = Guid.Empty;
            ep.SetMute(mute, ref g);
        } catch {}
    }
    public static bool IsOutputActive() {
        try {
            var dev = GetDev(); if (dev == null) return false;
            Guid iid = typeof(IAudioMeterVol).GUID; object o;
            if (dev.Activate(ref iid, 23, IntPtr.Zero, out o) != 0 || o == null) return false;
            float pk = 0; ((IAudioMeterVol)o).GetPeakValue(out pk);
            return pk > 0.0001f;
        } catch { return false; }
    }
    public static void SendPlayPauseKey() {
        keybd_event(0xB3, 0, 1, UIntPtr.Zero);
        System.Threading.Thread.Sleep(35);
        keybd_event(0xB3, 0, 3, UIntPtr.Zero);
    }
    [DllImport("user32.dll")] public static extern IntPtr FindWindow(string cls, string win);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hAfter, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern int GetSystemMetrics(int nIndex);
    [StructLayout(LayoutKind.Sequential)] public struct RECT_T { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT_T lpRect);
    public static void SendWinKeyCombo(byte vk) {
        keybd_event(0x5B, 0, 0, UIntPtr.Zero);
        System.Threading.Thread.Sleep(25);
        keybd_event(vk, 0, 0, UIntPtr.Zero);
        System.Threading.Thread.Sleep(25);
        keybd_event(vk, 0, 2, UIntPtr.Zero);
        System.Threading.Thread.Sleep(25);
        keybd_event(0x5B, 0, 2, UIntPtr.Zero);
    }
    public static void SetDefaultEndpoint(string id) {
        try {
            if (string.IsNullOrEmpty(id)) return;
            var pc = (IPolicyConfigCtrl)(new PolicyConfigClientCtrl());
            pc.SetDefaultEndpoint(id, 0);
            pc.SetDefaultEndpoint(id, 1);
            pc.SetDefaultEndpoint(id, 2);
        } catch {}
    }
    public static int Get() {
        try {
            var ep = GetEp(); if (ep == null) return 50;
            bool muted = false; ep.GetMute(out muted);
            if (muted) return 0;
            float lvl = 0; ep.GetMasterVolumeLevelScalar(out lvl);
            return (int)Math.Round(lvl * 100.0f);
        } catch { return 50; }
    }
    public static void Set(int pct) {
        try {
            var ep = GetEp(); if (ep == null) return;
            Guid g = Guid.Empty;
            float scalar = Math.Max(0.0f, Math.Min(1.0f, pct / 100.0f));
            ep.SetMasterVolumeLevelScalar(scalar, ref g);
            ep.SetMute(pct <= 0, ref g);
        } catch {}
    }
}
`

let _ctrlChild: ReturnType<typeof spawn> | null = null
let _ctrlTmp = ''
let _ctrlQueryId = 0
let _ctrlOutBuf = ''
let _ctrlIdleTimer: ReturnType<typeof setTimeout> | null = null
let _win32UsingHelper = false
const _ctrlPending = new Map<string, { resolve: (v: string) => void; timer: ReturnType<typeof setTimeout> }>()

function ensureControlWorker(): ReturnType<typeof spawn> | null {
  if (_ctrlChild && !_ctrlChild.killed && _ctrlChild.stdin?.writable) return _ctrlChild
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime 2>$null
Add-Type -AssemblyName UIAutomationClient 2>$null
Add-Type -AssemblyName UIAutomationTypes 2>$null
Add-Type -TypeDefinition @'
${CORE_AUDIO_VOL_CS}
'@ -IgnoreWarnings 2>$null
[Windows.Devices.Radios.Radio, Windows.Devices.Radios, ContentType=WindowsRuntime] | Out-Null
[Windows.Devices.Radios.RadioState, Windows.Devices.Radios, ContentType=WindowsRuntime] | Out-Null
[Windows.Devices.Radios.RadioAccessStatus, Windows.Devices.Radios, ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime] | Out-Null
$asTaskM = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and
    $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq ('IAsyncOperation' + [char]96 + '1')
})[0]
function WinRTAwait($op, $T) {
    $t = $asTaskM.MakeGenericMethod($T).Invoke($null, @($op))
    if ($t.Wait(3500)) { return $t.Result }
    return $null
}
WinRTAwait ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus]) | Out-Null
$briMethods = Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods -ErrorAction SilentlyContinue | Select-Object -First 1
$smtcMgr = WinRTAwait ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])

function Pause-PlayingBeforeBt {
    $paused = $false
    try {
        if (-not $smtcMgr) {
            $script:smtcMgr = WinRTAwait ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
        }
        if ($smtcMgr) {
            foreach ($s in @($smtcMgr.GetSessions())) {
                if (-not $s) { continue }
                $pb = $s.GetPlaybackInfo()
                if ($pb.PlaybackStatus -eq [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackStatus]::Playing) {
                    WinRTAwait ($s.TryPauseAsync()) ([bool]) | Out-Null
                    $paused = $true
                }
            }
        }
    } catch {}
    if ($paused) { Start-Sleep -Milliseconds 150 }
}

function Set-RadioState($kind, $on) {
    try {
        $radios = WinRTAwait ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
        if (-not $radios) { return }
        $target = $radios | Where-Object { [string]$_.Kind -eq $kind } | Select-Object -First 1
        if ($target) {
            $st = if ($on) { [Windows.Devices.Radios.RadioState]::On } else { [Windows.Devices.Radios.RadioState]::Off }
            WinRTAwait ($target.SetStateAsync($st)) ([Windows.Devices.Radios.RadioAccessStatus]) | Out-Null
        }
    } catch {}
}

function Set-NightLightState($on) {
    try {
        $p = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\CloudStore\\Store\\DefaultAccount\\Current\\default$windows.data.bluelightreduction.bluelightreductionstate\\windows.data.bluelightreduction.bluelightreductionstate'
        if (-not (Test-Path $p)) { return }
        $d = [byte[]](Get-ItemProperty -Path $p -Name Data).Data
        if (-not $d -or $d.Length -lt 25) { return }
        $isOn = ($d[23] -eq 0x10 -and $d[24] -eq 0x00)
        if ($on -eq $isOn) { return }
        if ($on) {
            $n = New-Object byte[] ($d.Length + 2)
            [Array]::Copy($d, 0, $n, 0, 23)
            $n[23] = 0x10; $n[24] = 0x00
            [Array]::Copy($d, 23, $n, 25, $d.Length - 23)
            $n[18] = 0x15
        } else {
            $n = New-Object byte[] ($d.Length - 2)
            [Array]::Copy($d, 0, $n, 0, 23)
            [Array]::Copy($d, 25, $n, 23, $d.Length - 25)
            $n[18] = 0x13
        }
        for ($i = 10; $i -le 14; $i++) {
            if ($n[$i] -lt 0xFF) { $n[$i] = [byte]($n[$i] + 1); break }
            $n[$i] = 0
        }
        Set-ItemProperty -Path $p -Name Data -Value $n -Type Binary
    } catch {}
}

function Find-OverflowWin {
    $ov = [CoreAudioVol]::FindWindow('TopLevelWindowForOverflowXamlIsland', $null)
    if ($ov -eq [IntPtr]::Zero) { $ov = [CoreAudioVol]::FindWindow('NotifyIconOverflowWindow', $null) }
    return $ov
}

function Invoke-TrayChevron($tray) {
    try {
        $el = [System.Windows.Automation.AutomationElement]::FromHandle($tray)
        $cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
        foreach ($b in $el.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)) {
            $nm = $b.Current.Name
            $aid = $b.Current.AutomationId
            if ($nm -match 'hidden|overflow' -or $aid -match 'SystemTray|Chevron') {
                $pat = $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
                if ($pat) { $pat.Invoke(); return $true }
            }
        }
    } catch {}
    return $false
}

function Open-WinTrayOverflow($arg) {
    try {
        $parts = ($arg -split ',')
        $ax = if ($parts.Count -ge 2) { [int]$parts[0] } else { [int]([CoreAudioVol]::GetSystemMetrics(0) / 2) }
        $ay = if ($parts.Count -ge 2) { [int]$parts[1] } else { [CoreAudioVol]::GetSystemMetrics(1) - 70 }

        $ov = Find-OverflowWin
        if ($ov -ne [IntPtr]::Zero -and [CoreAudioVol]::IsWindowVisible($ov)) {
            [CoreAudioVol]::ShowWindow($ov, 0) | Out-Null
            return
        }
        $tray = [CoreAudioVol]::FindWindow('Shell_TrayWnd', $null)
        if ($tray -eq [IntPtr]::Zero) { return }

        # Try invoking without showing Shell_TrayWnd first
        $ok = Invoke-TrayChevron $tray
        $ov = [IntPtr]::Zero
        for ($i = 0; $i -lt 8; $i++) {
            Start-Sleep -Milliseconds 25
            $cand = Find-OverflowWin
            if ($cand -ne [IntPtr]::Zero -and [CoreAudioVol]::IsWindowVisible($cand)) { $ov = $cand; break }
        }

        # Only if Windows refused while hidden, briefly show without activating, invoke, and re-hide immediately
        if ($ov -eq [IntPtr]::Zero) {
            [CoreAudioVol]::ShowWindow($tray, 8) | Out-Null
            Start-Sleep -Milliseconds 25
            if (-not (Invoke-TrayChevron $tray)) {
                [CoreAudioVol]::SendWinKeyCombo(0x42)
                Start-Sleep -Milliseconds 50
                [CoreAudioVol]::keybd_event(0x20, 0, 0, [UIntPtr]::Zero)
                [CoreAudioVol]::keybd_event(0x20, 0, 2, [UIntPtr]::Zero)
            }
            for ($i = 0; $i -lt 10; $i++) {
                Start-Sleep -Milliseconds 25
                $cand = Find-OverflowWin
                if ($cand -ne [IntPtr]::Zero -and [CoreAudioVol]::IsWindowVisible($cand)) { $ov = $cand; break }
            }
            [CoreAudioVol]::ShowWindow($tray, 0) | Out-Null
            [CoreAudioVol]::SetWindowPos($tray, [IntPtr]::Zero, 0, 9999, 0, 0, 0x0001 -bor 0x0002 -bor 0x0010) | Out-Null
        }

        if ($ov -ne [IntPtr]::Zero) {
            $sw = [CoreAudioVol]::GetSystemMetrics(0)
            $r = New-Object CoreAudioVol+RECT_T
            if ([CoreAudioVol]::GetWindowRect($ov, [ref]$r)) {
                $w = [Math]::Max(120, $r.Right - $r.Left)
                $h = [Math]::Max(80, $r.Bottom - $r.Top)
                $tx = [Math]::Max(8, [Math]::Min($sw - $w - 8, [int]($ax - ($w / 2))))
                $ty = [Math]::Max(8, [int]($ay - $h - 14))
                [CoreAudioVol]::SetWindowPos($ov, [IntPtr](-1), $tx, $ty, 0, 0, 0x0001 -bor 0x0040) | Out-Null
            }
        }
    } catch {}
}

while (($line = [Console]::In.ReadLine()) -ne $null) {
    $line = $line.Trim()
    if (-not $line) { continue }
    $idx = $line.IndexOf(':')
    if ($idx -lt 1) { continue }
    $cmd = $line.Substring(0, $idx)
    $arg = $line.Substring($idx + 1)
    switch ($cmd) {
        'VOL'  { [CoreAudioVol]::Set([int]$arg) }
        'BRI'  {
            if (-not $briMethods) {
                $briMethods = Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods -ErrorAction SilentlyContinue | Select-Object -First 1
            }
            if ($briMethods) { $briMethods.WmiSetBrightness(0, [int]$arg) | Out-Null }
        }
        'WIFI' { Set-RadioState 'WiFi' ($arg -eq '1') }
        'BT'   {
            Pause-PlayingBeforeBt
            Set-RadioState 'Bluetooth' ($arg -eq '1')
        }
        'NL'      { Set-NightLightState ($arg -eq '1') }
        'ADEV'    { [CoreAudioVol]::SetDefaultEndpoint($arg) }
        'MMUTE'   { [CoreAudioVol]::SetMicMute($arg -eq '1') }
        'WINA'    { [CoreAudioVol]::SendWinKeyCombo(0x41) }
        'WINN'    { [CoreAudioVol]::SendWinKeyCombo(0x4E) }
        'WINTRAY' { Open-WinTrayOverflow $arg }
        'Q' {
            $qParts = $arg -split ':', 2
            $qid = $qParts[0]
            $qop = if ($qParts.Length -gt 1) { $qParts[1] } else { '' }
            $res = ''
            switch ($qop) {
                'VOL' { $res = [string]([CoreAudioVol]::Get()) }
                'BRI' {
                    try {
                        $b = (Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness
                        $res = [string]$b
                    } catch { $res = '80' }
                }
                'BAT' {
                    try {
                        $b = Get-WmiObject Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1
                        $pct = if ($b) { $b.EstimatedChargeRemaining } else { 100 }
                        $chg = if ($b) { $b.BatteryStatus -eq 2 } else { $true }
                        $res = "$pct|$chg"
                    } catch { $res = '100|True' }
                }
                'WIFI' {
                    try {
                        $wEnabled = $true
                        $radios = WinRTAwait ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
                        if ($radios) {
                            $w = $radios | Where-Object { [string]$_.Kind -eq 'WiFi' } | Select-Object -First 1
                            if ($w) { $wEnabled = ([string]$w.State -eq 'On') }
                        }
                        $raw = netsh wlan show interfaces 2>$null
                        $ssid = ($raw | Select-String '^\\s+SSID\\s*:\\s*(.+)$' | Select-Object -First 1)
                        $connected = ($raw | Select-String 'State\\s*:\\s*connected' | Measure-Object).Count -gt 0
                        $ssidVal = if ($ssid) { $ssid.Matches[0].Groups[1].Value.Trim() } else { '' }
                        $eth = ([System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object {
                            $_.OperationalStatus -eq 'Up' -and
                            [string]$_.NetworkInterfaceType -like '*Ethernet*' -and
                            $_.Description -notmatch 'Virtual|VMware|VirtualBox|Hyper-V|WSL|Loopback|Bluetooth|TAP|TUN|VPN|WireGuard|Tailscale|ZeroTier|vEthernet' -and
                            $_.GetIPProperties().GatewayAddresses.Count -gt 0
                        } | Measure-Object).Count -gt 0
                        $res = "$ssidVal|$connected|$wEnabled|$eth"
                    } catch { $res = '|False|True|False' }
                }
            }
            [Console]::Out.WriteLine("R:$($qid):$($res)")
            [Console]::Out.Flush()
        }
    }
}
`
  _ctrlTmp = join(tmpdir(), `viziondeck_ctrl_${Date.now()}_${Math.random().toString(36).slice(2)}.ps1`)
  writeFileSync(_ctrlTmp, `\uFEFF${script}`, 'utf8')
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', _ctrlTmp],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }
  )
  _ctrlOutBuf = ''
  child.stdout?.on('data', (chunk: Buffer) => {
    _ctrlOutBuf += chunk.toString('utf8')
    let idx: number
    while ((idx = _ctrlOutBuf.indexOf('\n')) !== -1) {
      const line = _ctrlOutBuf.slice(0, idx).replace(/\r$/, '')
      _ctrlOutBuf = _ctrlOutBuf.slice(idx + 1)
      if (!line.startsWith('R:')) continue
      const rest = line.slice(2)
      const sep = rest.indexOf(':')
      if (sep === -1) continue
      const id = rest.slice(0, sep)
      const val = rest.slice(sep + 1)
      const pending = _ctrlPending.get(id)
      if (pending) {
        clearTimeout(pending.timer)
        _ctrlPending.delete(id)
        pending.resolve(val)
      }
    }
  })
  const flushCtrlPending = () => {
    for (const [id, p] of _ctrlPending) {
      clearTimeout(p.timer)
      p.resolve('')
      _ctrlPending.delete(id)
    }
  }
  child.on('close', () => {
    flushCtrlPending()
    try { if (_ctrlTmp) unlinkSync(_ctrlTmp) } catch { }
    _ctrlTmp = ''
    if (_ctrlChild === child) _ctrlChild = null
  })
  child.on('error', () => {
    flushCtrlPending()
    try { if (_ctrlTmp) unlinkSync(_ctrlTmp) } catch { }
    _ctrlTmp = ''
    if (_ctrlChild === child) _ctrlChild = null
  })
  _ctrlChild = child
  return child
}

function touchCtrlIdleTimer(): void {
  if (_ctrlIdleTimer) clearTimeout(_ctrlIdleTimer)
  _ctrlIdleTimer = setTimeout(() => {
    _ctrlIdleTimer = null
    if (_ctrlPending.size === 0 && _ctrlChild) {
      try { _ctrlChild.kill() } catch { }
    }
  }, 30_000)
}

function sendControlCmd(cmd: string): void {
  const isRustCmd = cmd.startsWith('VOL:') || cmd === 'WINA:1' || cmd === 'WINN:1'
  if (isRustCmd && _win32UsingHelper && _win32Child?.stdin?.writable) {
    try {
      _win32Child.stdin.write(`${cmd}\n`)
      return
    } catch { /* fallback below */ }
  }
  const child = ensureControlWorker()
  try {
    child?.stdin?.write(`${cmd}\n`)
    touchCtrlIdleTimer()
  } catch { /* ignore */ }
}

function queryControlCmd(op: string, timeoutMs = 4000): Promise<string> {
  const isRustOp = op === 'BAT' || op === 'WIFI' || op === 'VOL'
  const useRust = isRustOp && _win32UsingHelper && !!_win32Child?.stdin?.writable
  const child = useRust ? _win32Child : ensureControlWorker()
  if (!child?.stdin?.writable) return Promise.resolve('')
  const id = String(++_ctrlQueryId)
  if (!useRust) touchCtrlIdleTimer()
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      _ctrlPending.delete(id)
      resolve('')
    }, timeoutMs)
    _ctrlPending.set(id, { resolve, timer })
    try {
      child.stdin!.write(`Q:${id}:${op}\n`)
    } catch {
      clearTimeout(timer)
      _ctrlPending.delete(id)
      resolve('')
    }
  })
}

// ─── Electron icon cache ──────────────────────────────────────────────────────

const _iconCache = new Map<string, string>()
const _albumArtCache = new Map<string, { art: string | null; duration: number; ts: number }>()

function cleanMusicQuery(s: string): string {
  return s
    .replace(/^(?:\s*(?:\(paused\)|\(playing\)|\(\d+\s*\/\s*\d+\)|[▶⏸⏹♫♪]))+\s*/i, '')
    .replace(/\s*[\(\[](?:feat\.?|ft\.?|official\s*video|official\s*audio|lyric\s*video|lyrics|audio|hd|4k|flac|mp3|remaster(?:ed)?[^\)\]]*)[\)\]]/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
}

async function fetchJson(url: string, headers?: Record<string, string>): Promise<any | null> {
  try {
    const fn = net?.fetch ? net.fetch.bind(net) : fetch
    const res = await fn(url, { headers, signal: AbortSignal.timeout(4500) })
    if (!res.ok) return null
    return await res.json()
  } catch { return null }
}

async function downloadAsBase64(url: string): Promise<string | null> {
  try {
    const fn = net?.fetch ? net.fetch.bind(net) : fetch
    const res = await fn(url, { signal: AbortSignal.timeout(4500) })
    if (!res.ok) return null
    const buf = Buffer.from(await res.arrayBuffer())
    return buf.length > 0 ? buf.toString('base64') : null
  } catch { return null }
}

async function tryItunesArt(query: string, country = ''): Promise<{ art: string; duration: number } | null> {
  if (!query) return null
  const cParam = country ? `&country=${country}` : ''
  const data = await fetchJson(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&limit=5${cParam}`)
  const results: any[] = Array.isArray(data?.results) ? data.results : []
  for (const r of results) {
    if (r?.artworkUrl100) {
      const b64 = await downloadAsBase64(String(r.artworkUrl100).replace('100x100bb', '300x300bb'))
      if (b64) {
        const dur = r.trackTimeMillis ? Math.round(Number(r.trackTimeMillis) / 1000) : 0
        return { art: b64, duration: dur }
      }
    }
  }
  return null
}

async function tryDeezerArt(query: string): Promise<{ art: string; duration: number } | null> {
  if (!query) return null
  const data = await fetchJson(`https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=5`)
  const items: any[] = Array.isArray(data?.data) ? data.data : []
  for (const item of items) {
    const url: string | undefined = item?.album?.cover_big || item?.album?.cover_medium || item?.album?.cover
    if (url) {
      const b64 = await downloadAsBase64(url)
      if (b64) {
        const dur = item.duration ? Math.round(Number(item.duration)) : 0
        return { art: b64, duration: dur }
      }
    }
  }
  return null
}

async function tryMusicBrainzArt(title: string, artist: string): Promise<string | null> {
  if (!title) return null
  const q = artist ? `recording:"${title}" AND artist:"${artist}"` : `recording:"${title}"`
  const data = await fetchJson(
    `https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(q)}&fmt=json&limit=4`,
    { 'User-Agent': 'VizionDeck/1.0 (https://github.com/Dhusyanth2005/vizion)' }
  )
  const recs: any[] = Array.isArray(data?.recordings) ? data.recordings : []
  for (const rec of recs) {
    const releases: any[] = Array.isArray(rec?.releases) ? rec.releases : []
    for (const rel of releases) {
      if (!rel?.id) continue
      const b64 = await downloadAsBase64(`https://coverartarchive.org/release/${rel.id}/front-250`)
      if (b64) return b64
    }
  }
  return null
}

function parseDurationSec(txt: string): number {
  const parts = txt.split(':').map(Number)
  if (parts.some(isNaN)) return 0
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  return 0
}

async function tryYouTubeMusicArt(title: string, artist: string): Promise<{ art: string; duration: number } | null> {
  if (!title) return null
  try {
    const query = `${title} ${artist}`.trim()
    const fn = net?.fetch ? net.fetch.bind(net) : fetch
    const res = await fn('https://music.youtube.com/youtubei/v1/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Origin': 'https://music.youtube.com',
        'Referer': 'https://music.youtube.com/'
      },
      body: JSON.stringify({
        context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20240724.01.00', hl: 'en', gl: 'US' } },
        query,
        params: 'EgWKAQIIAWoMEAMQBBAJEAoQBRAV'
      }),
      signal: AbortSignal.timeout(5000)
    })
    if (!res.ok) return null
    const d: any = await res.json()
    const tabs: any[] = d?.contents?.tabbedSearchResultsRenderer?.tabs ?? []
    const sections: any[] = tabs[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? []

    const titleWords  = title.toLowerCase().split(/\s+/).filter(w => w.length > 1)
    const artistWords = artist.toLowerCase().split(/\s+/).filter(w => w.length > 1)

    let bestUrl: string | null = null
    let bestDur = 0
    let bestScore = -Infinity

    for (const sec of sections) {
      const items: any[] = sec?.musicShelfRenderer?.contents ?? []
      for (const it of items.slice(0, 6)) {
        const r = it?.musicResponsiveListItemRenderer
        if (!r) continue
        const thumbs: any[] = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? []
        const rawUrl: string | undefined = thumbs[thumbs.length - 1]?.url
        if (!rawUrl) continue

        const vTitle = (r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.map((x: any) => x.text).join('') ?? '').toLowerCase()
        const sub    = (r.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.map((x: any) => x.text).join('') ?? '').toLowerCase()

        let titleHits = 0
        for (const w of titleWords) { if (vTitle.includes(w)) titleHits++ }
        if (titleWords.length > 0 && titleHits < Math.ceil(titleWords.length * 0.5)) continue

        let artistHits = 0
        for (const w of artistWords) {
          if (sub.includes(w) || vTitle.includes(w)) artistHits++
        }
        if (artistWords.length > 0 && artistHits === 0) continue

        const score = titleHits * 4 + artistHits * 3
        if (score > bestScore) {
          bestScore = score
          bestUrl = rawUrl.replace(/=w\d+-h\d+/, '=w360-h360')
          const durMatch = sub.match(/(\d+:\d+(?::\d+)?)\s*$/)
          bestDur = durMatch ? parseDurationSec(durMatch[1]) : 0
        }
      }
    }

    if (!bestUrl || bestScore < 4) return null
    const b64 = await downloadAsBase64(bestUrl)
    return b64 ? { art: b64, duration: bestDur } : null
  } catch { return null }
}

async function fetchAlbumArtFallback(title: string, artist: string, album = ''): Promise<{ art: string | null; duration: number }> {
  const key = `${title}::${artist}`.toLowerCase()
  const cached = _albumArtCache.get(key)
  if (cached) {
    if (cached.art) return { art: cached.art, duration: cached.duration }
    if (Date.now() - cached.ts < 30_000) return { art: null, duration: 0 }
  }

  let cTitle  = cleanMusicQuery(title)
  let cArtist = artist.toLowerCase() === 'feishin' ? '' : cleanMusicQuery(artist)
  if (cArtist) {
    const dup = cArtist.match(/^(.+?)\s+[-–—]\s+(.+)$/)
    if (dup) {
      const left = dup[1].trim(), right = dup[2].trim()
      if (right.toLowerCase() === cTitle.toLowerCase()) { cTitle = left; cArtist = right }
      else if (left.toLowerCase() === cTitle.toLowerCase()) { cTitle = right; cArtist = left }
    }
  }
  const firstArtist = cArtist.split(/[,;&\/]/)[0]?.trim() ?? ''
  const cAlbum  = cleanMusicQuery(album)

  const queries = Array.from(new Set([
    `${cTitle} ${cArtist}`.trim(),
    firstArtist && firstArtist !== cArtist ? `${cTitle} ${firstArtist}`.trim() : '',
    cAlbum && firstArtist ? `${cAlbum} ${firstArtist}`.trim() : '',
    cTitle,
  ].filter(Boolean)))

  let art: string | null = null
  let duration = 0
  for (const q of queries) {
    const hit = await tryItunesArt(q)
    if (hit) { art = hit.art; duration = hit.duration; break }
  }
  if (!art) {
    for (const q of queries) {
      const hit = await tryItunesArt(q, 'in')
      if (hit) { art = hit.art; duration = hit.duration; break }
    }
  }
  if (!art) {
    for (const q of queries) {
      const hit = await tryDeezerArt(q)
      if (hit) { art = hit.art; duration = hit.duration; break }
    }
  }
  if (!art && cTitle) {
    art = await tryMusicBrainzArt(cTitle, firstArtist)
  }
  if (!art && cTitle) {
    const hit = await tryYouTubeMusicArt(cTitle, firstArtist)
    if (hit) { art = hit.art; if (duration === 0) duration = hit.duration }
  }

  console.log(`[Media] art lookup "${cTitle}" / "${cArtist}" -> ${art ? `OK (${art.length} chars, dur=${duration}s)` : 'MISS'}`)
  if (_albumArtCache.size > 60) _albumArtCache.clear()
  _albumArtCache.set(key, { art, duration, ts: Date.now() })
  return { art, duration }
}

async function getElectronIcon(exePath: string): Promise<string> {
  if (!exePath || !exePath.includes('\\')) return ''
  if (_iconCache.has(exePath)) return _iconCache.get(exePath)!
  try {
    const img = await electronApp.getFileIcon(exePath, { size: 'large' })
    const b64 = img.toPNG().toString('base64')
    if (b64) _iconCache.set(exePath, b64)
    return b64
  } catch { return '' }
}

// ─── C++ addon (optional) ─────────────────────────────────────────────────────

let _addon: any = null
function tryAddon(): any {
  if (_addon !== null) return _addon
  try {
    const p = join(electronApp.getAppPath(), 'native/prebuilt/viziondeck_native.node')
    _addon = require(p)
    console.log('[NativeBridge] C++ addon loaded')
  } catch { _addon = false }
  return _addon || null
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface AppInfo { pid: number; hwnd: number; title: string; exe: string; icon: string; aumid?: string }
export interface InstalledApp { name: string; appId: string; exe: string; icon: string }
export interface MediaInfo { title: string; artist: string; album: string; albumArt: string | null; isPlaying: boolean; duration: number; position: number }
export interface BatteryInfo { percentage: number; isCharging: boolean; timeRemaining: number }
export interface WifiInfo { connected: boolean; ethernetConnected: boolean; ssid: string; signalStrength: number; enabled: boolean }
export interface BtInfo { enabled: boolean; devices: { name: string; connected: boolean }[] }
export interface AudioDeviceInfo { id: string; name: string; isDefault: boolean; peak: number; isPlaying: boolean }

let _installedAppsCache: InstalledApp[] | null = null

async function decodeRunningApps(trimmed: string, logCount = false): Promise<AppInfo[]> {
  if (!trimmed || trimmed === '[]') return []
  let raw: any[]
  try {
    const p = JSON.parse(trimmed)
    raw = Array.isArray(p) ? p : [p]
  } catch (err) {
    console.error('[getRunningApps] JSON parse error:', err, trimmed.slice(0, 200))
    return []
  }
  const decoded = raw
    .map(a => ({
      pid: Number(a.pid ?? 0),
      hwnd: Number(a.hwnd ?? 0),
      title: a.title ? Buffer.from(String(a.title), 'base64').toString('utf8') : '',
      exe: a.exe ? Buffer.from(String(a.exe), 'base64').toString('utf8') : '',
      aumid: a.aumid ? Buffer.from(String(a.aumid), 'base64').toString('utf8') : '',
      winIcon: a.icon ? String(a.icon) : '',
    }))
    .filter(a => a.pid > 0 && a.hwnd > 0)

  // Merge UWP apps regardless of process order:
  // ApplicationFrameHost owns the visible clickable HWND,
  // while the inner UWP process (e.g. SystemSettings.exe) owns the real icon.
  const isFrameHost = (exe: string) => exe.toLowerCase().includes('applicationframehost')
  const merged: typeof decoded = []
  const consumedIndices = new Set<number>()

  // Pass 1: resolve every ApplicationFrameHost window
  for (let i = 0; i < decoded.length; i++) {
    const item = decoded[i]
    if (!isFrameHost(item.exe) || !item.title) continue
    const tLow = item.title.trim().toLowerCase()
    const matchIdx = decoded.findIndex((other, j) => {
      if (j === i || consumedIndices.has(j) || isFrameHost(other.exe)) return false
      const oTitle = other.title.trim().toLowerCase()
      const oExe = other.exe.toLowerCase()
      if (oTitle === tLow) return true
      if (oTitle && (oTitle.includes(tLow) || tLow.includes(oTitle))) return true
      if (tLow.includes('settings') && oExe.includes('systemsettings')) return true
      return false
    })
    if (matchIdx !== -1) {
      consumedIndices.add(matchIdx)
      merged.push({
        pid: item.pid,
        hwnd: item.hwnd,             // visible ApplicationFrameWindow HWND
        title: item.title,
        exe: decoded[matchIdx].exe, // real app exe for icon
        aumid: item.aumid || decoded[matchIdx].aumid,
        winIcon: decoded[matchIdx].winIcon || item.winIcon
      })
    } else {
      merged.push(item)
    }
    consumedIndices.add(i)
  }

  // Pass 2: push all remaining non-consumed apps
  for (let i = 0; i < decoded.length; i++) {
    if (!consumedIndices.has(i)) merged.push(decoded[i])
  }

  const apps = await Promise.all(merged.map(async (a): Promise<AppInfo> => ({
    pid: a.pid,
    hwnd: a.hwnd,
    title: a.title,
    exe: a.exe,
    aumid: a.aumid || undefined,
    icon: a.winIcon || await getElectronIcon(a.exe)
  })))
  if (logCount) {
    console.log('[getRunningApps] count:', apps.length, apps.map(a => a.exe.split('\\').pop() || a.title))
  }
  return apps
}

async function parseMediaLine(out: string, sep = '~~SEP~~'): Promise<MediaInfo | null> {
  if (!out || out === 'NULL') return null
  const parts = out.split(sep)
  let title = (parts[0]?.trim() ?? '')
    .replace(/^(?:\s*(?:\(paused\)|\(playing\)|\(\d+\s*\/\s*\d+\)|[▶⏸⏹♫♪]))+\s*/i, '')
    .replace(/\s*[-–—]\s*Feishin\s*$/i, '')
    .trim()
  if (!title) return null
  let artist = (parts[1]?.trim() ?? '')
    .replace(/\s*[-–—]\s*Feishin\s*$/i, '')
    .trim()
  if (!artist) {
    const m = title.match(/^(.+?)\s+[-–—]\s+(.+)$/)
    if (m) {
      title = m[1].trim()
      artist = m[2].trim()
    }
  }
  const album = parts[2]?.trim() ?? ''
  const isPlaying = parts[3]?.trim().toLowerCase() === 'true'
  let duration = parseInt(parts[4] ?? '0', 10) || 0
  const position = parseInt(parts[5] ?? '0', 10) || 0
  let albumArt: string | null = parts[6]?.replace(/\s+/g, '') || null

  if (albumArt) {
    const key = `${title}::${artist}`.toLowerCase()
    if (_albumArtCache.size > 60) _albumArtCache.clear()
    _albumArtCache.set(key, { art: albumArt, duration, ts: Date.now() })
  } else {
    const fb = await fetchAlbumArtFallback(title, artist, album)
    albumArt = fb.art
    if (duration === 0 && fb.duration > 0) duration = fb.duration
  }

  return {
    title,
    artist,
    album,
    albumArt,
    isPlaying,
    duration,
    position
  }
}

// ─── Shared Win32 Watcher (1 PS process for TBGuard + FgWatch + RunningApps) ─
let _win32Child: ReturnType<typeof spawn> | null = null
let _win32Tmp = ''
let _win32TbCount = 0
const _win32FgListeners = new Set<(onDesktop: boolean) => void>()
const _win32FgHwndListeners = new Set<(hwnd: number) => void>()
const _win32AppsListeners = new Set<(apps: AppInfo[]) => void>()
const _wpPauseListeners = new Set<(paused: boolean, reason: string) => void>()
const _recExportListeners = new Set<(pct: number) => void>()
let _lastFgDesktop: boolean | null = null
let _lastWin32Apps: AppInfo[] | null = null

function maybeStopWin32Watcher(): void {
  if (_win32TbCount === 0 && _win32FgListeners.size === 0 && _win32FgHwndListeners.size === 0 && _win32AppsListeners.size === 0) {
    try { _win32Child?.kill() } catch { }
    _win32Child = null
    try { if (_win32Tmp) unlinkSync(_win32Tmp) } catch { }
    _win32Tmp = ''
  }
}

function resolveWin32HelperPath(): string | null {
  const candidates: string[] = []
  if (process.resourcesPath) {
    candidates.push(join(process.resourcesPath, 'viziondeck-helper.exe'))
  }
  candidates.push(
    join(process.cwd(), 'native', 'viziondeck-helper', 'target', 'release', 'viziondeck-helper.exe'),
    join(__dirname, '../../native/viziondeck-helper/target/release/viziondeck-helper.exe')
  )
  for (const p of candidates) {
    try {
      if (existsSync(p)) return p
    } catch { }
  }
  return null
}

function attachWin32WatcherStdout(child: ReturnType<typeof spawn>, cleanupTmp = false): void {
  let buf = ''
  child.stdout?.on('data', (d: Buffer) => {
    buf += d.toString('utf8')
    const lines = buf.split(/\r?\n/)
    buf = lines.pop() ?? ''
    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line) continue
      if (line === 'FG:D' || line === 'FG:A') {
        const onDesk = line === 'FG:D'
        _lastFgDesktop = onDesk
        for (const fn of _win32FgListeners) { try { fn(onDesk) } catch { } }
      } else if (line.startsWith('FGHWND:')) {
        const hwnd = Number(line.slice(7))
        if (Number.isFinite(hwnd) && hwnd > 0) {
          for (const fn of _win32FgHwndListeners) { try { fn(hwnd) } catch { } }
        }
      } else if (line.startsWith('R:')) {
        const rest = line.slice(2)
        const sep = rest.indexOf(':')
        if (sep !== -1) {
          const id = rest.slice(0, sep)
          const val = rest.slice(sep + 1)
          const pending = _ctrlPending.get(id)
          if (pending) {
            clearTimeout(pending.timer)
            _ctrlPending.delete(id)
            pending.resolve(val)
          }
        }
      } else if (line === 'BT:PAUSED') {
        for (const fn of _winrtBtListeners) { try { fn() } catch { } }
      } else if (line.startsWith('MEDIA:')) {
        const payload = line.slice(6)
        parseMediaLine(payload, '~~SEP~~').then((m) => {
          for (const fn of _winrtMediaListeners) { try { fn(m) } catch { } }
        }).catch(() => {})
      } else if (line.startsWith('NOTIF:')) {
        try {
          const p = JSON.parse(line.slice(6))
          const notif = {
            id: Number(p.id) || Date.now(),
            app:   p.app   ? Buffer.from(String(p.app),   'base64').toString('utf8') : '',
            title: p.title ? Buffer.from(String(p.title), 'base64').toString('utf8') : '',
            body:  p.body  ? Buffer.from(String(p.body),  'base64').toString('utf8') : '',
          }
          for (const fn of _winrtNotifListeners) { try { fn(notif) } catch { } }
        } catch { /* ignore */ }
      } else if (line.startsWith('WP:PAUSE:')) {
        const reason = line.slice(9).trim()
        for (const fn of _wpPauseListeners) { try { fn(true, reason) } catch { } }
      } else if (line === 'WP:RESUME') {
        for (const fn of _wpPauseListeners) { try { fn(false, '') } catch { } }
      } else if (line.startsWith('REC_EXPORT:')) {
        const pct = Number(line.slice(11).trim())
        if (Number.isFinite(pct)) {
          for (const fn of _recExportListeners) { try { fn(pct) } catch { } }
        }
      } else if (line.startsWith('APPS:')) {
        const json = line.slice(5)
        decodeRunningApps(json, false).then((apps) => {
          _lastWin32Apps = apps
          for (const fn of _win32AppsListeners) { try { fn(apps) } catch { } }
        }).catch(() => {})
      }
    }
  })
  const onDone = () => {
    if (cleanupTmp) {
      try { if (_win32Tmp) unlinkSync(_win32Tmp) } catch { }
      _win32Tmp = ''
    }
    if (_win32Child === child) {
      _win32Child = null
      _win32UsingHelper = false
    }
  }
  child.on('close', onDone)
  child.on('error', onDone)
}

function ensureWin32Watcher(): void {
  if (_win32Child && !_win32Child.killed) return
  const selfPid = process.pid

  // Prefer lightweight native Rust helper when built (cuts PowerShell/.NET RAM overhead)
  const helperPath = resolveWin32HelperPath()
  if (helperPath) {
    try {
      const helper = spawn(helperPath, ['--self-pid', String(selfPid), '--with-winrt'], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore']
      })
      _win32Child = helper
      _win32UsingHelper = true
      attachWin32WatcherStdout(helper, false)
      return
    } catch {
      // Fall back to PowerShell watcher below
    }
  }

  const script = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public class TBGuard {
    [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string w);
    [DllImport("user32.dll")] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string w);
    [DllImport("user32.dll")] public static extern bool   IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern bool   ShowWindow(IntPtr h, int n);
    [DllImport("user32.dll")] public static extern bool   SetWindowPos(IntPtr h, IntPtr i, int x,int y,int cx,int cy, uint f);
    [DllImport("user32.dll")] public static extern int    GetWindowLong(IntPtr h, int idx);
    [DllImport("user32.dll")] public static extern int    SetWindowLong(IntPtr h, int idx, int val);
    [DllImport("user32.dll")] public static extern bool   SetLayeredWindowAttributes(IntPtr h, uint k, byte a, uint f);
}

public class FgWatch {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder sb, int max);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
}

public class IconExtractor {
    public delegate bool EnumWinProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWinProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
    [DllImport("user32.dll", EntryPoint="GetWindowLongW")] public static extern int GetWindowLong32(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);
    [DllImport("user32.dll")] public static extern IntPtr FindWindow(string cls, string win);
    [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out IntPtr lpdwResult);
    [DllImport("user32.dll", EntryPoint="GetClassLongPtrW")] public static extern IntPtr GetClassLongPtr64(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll", EntryPoint="GetClassLongW")] public static extern uint GetClassLong32(IntPtr hWnd, int nIndex);

    public static IntPtr GetClassIcon(IntPtr hWnd, int idx) {
        if (IntPtr.Size == 8) return GetClassLongPtr64(hWnd, idx);
        return new IntPtr(GetClassLong32(hWnd, idx));
    }

    public static bool HasVisibleExternalApp(uint selfPid) {
        bool found = false;
        EnumWindows((h, l) => {
            if (!IsWindowVisible(h) || IsIconic(h)) return true;
            if (GetWindowTextLength(h) == 0) return true;
            var cls = new StringBuilder(128);
            GetClassName(h, cls, 128);
            string c = cls.ToString();
            if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd" || c == "Windows.UI.Core.CoreWindow") return true;
            if (c != "CabinetWClass" && c != "ExploreWClass") {
                if (GetWindow(h, 4) != IntPtr.Zero) return true;
                int ex = GetWindowLong32(h, -20);
                if ((ex & 0x80) != 0 && (ex & 0x40000) == 0) return true;
            }
            int cloaked = 0;
            DwmGetWindowAttribute(h, 14, out cloaked, 4);
            if (cloaked != 0) return true;
            uint procId = 0;
            GetWindowThreadProcessId(h, out procId);
            if (procId != 0 && procId != selfPid) { found = true; return false; }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    public static List<long[]> ListWindows() {
        var res = new List<long[]>();
        EnumWindows((h, l) => {
            if (!IsWindowVisible(h)) return true;
            if (GetWindowTextLength(h) == 0) return true;
            var cls = new StringBuilder(128);
            GetClassName(h, cls, 128);
            string c = cls.ToString();
            if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd" || c == "Windows.UI.Core.CoreWindow") return true;
            if (c != "CabinetWClass" && c != "ExploreWClass") {
                if (GetWindow(h, 4) != IntPtr.Zero) return true;
                int ex = GetWindowLong32(h, -20);
                if ((ex & 0x80) != 0 && (ex & 0x40000) == 0) return true;
                int cloaked = 0;
                DwmGetWindowAttribute(h, 14, out cloaked, 4);
                if (cloaked != 0) return true;
            }
            uint procId = 0;
            GetWindowThreadProcessId(h, out procId);
            res.Add(new long[] { (long)procId, h.ToInt64() });
            return true;
        }, IntPtr.Zero);
        return res;
    }

    public static string GetTitle(long hwndVal) {
        var sb = new StringBuilder(512);
        GetWindowText(new IntPtr(hwndVal), sb, 512);
        return sb.ToString();
    }

    public static string GetIconBase64(long hwndVal) {
        IntPtr hWnd = new IntPtr(hwndVal);
        IntPtr hIcon = IntPtr.Zero;
        SendMessageTimeout(hWnd, 0x007F, new IntPtr(1), IntPtr.Zero, 2, 100, out hIcon);
        if (hIcon == IntPtr.Zero) SendMessageTimeout(hWnd, 0x007F, new IntPtr(2), IntPtr.Zero, 2, 100, out hIcon);
        if (hIcon == IntPtr.Zero) SendMessageTimeout(hWnd, 0x007F, IntPtr.Zero, IntPtr.Zero, 2, 100, out hIcon);
        if (hIcon == IntPtr.Zero) hIcon = GetClassIcon(hWnd, -14);
        if (hIcon == IntPtr.Zero) hIcon = GetClassIcon(hWnd, -34);
        if (hIcon == IntPtr.Zero) return "";
        try {
            using (Icon ic = Icon.FromHandle(hIcon))
            using (Bitmap bmp = ic.ToBitmap())
            using (MemoryStream ms = new MemoryStream()) {
                bmp.Save(ms, ImageFormat.Png);
                return Convert.ToBase64String(ms.ToArray());
            }
        } catch { return ""; }
    }
}
'@ -IgnoreWarnings 2>$null

function Guard-Tray($h) {
    if ($h -eq [IntPtr]::Zero) { return }
    $ex = [TBGuard]::GetWindowLong($h, -20)
    if (($ex -band 0x80020) -ne 0x80020) {
        [TBGuard]::SetWindowLong($h, -20, $ex -bor 0x80000 -bor 0x20) | Out-Null
        [TBGuard]::SetLayeredWindowAttributes($h, 0, 0, 2) | Out-Null
    }
    if ([TBGuard]::IsWindowVisible($h)) {
        [TBGuard]::SetLayeredWindowAttributes($h, 0, 0, 2) | Out-Null
        [TBGuard]::ShowWindow($h, 0) | Out-Null
        [TBGuard]::SetWindowPos($h, [IntPtr]::Zero, 0, 9999, 0, 0, 0x0001 -bor 0x0002 -bor 0x0010) | Out-Null
    }
}

$fgSb = New-Object System.Text.StringBuilder 128
$lastFg = ''
$lastFgHwnd = [Int64]0
$skip = 'TextInputHost','SearchHost','ShellExperienceHost','StartMenuExperienceHost','LockApp','LogonUI','ScreenClippingHost','Video.UI','msedgewebview2'
$iconCache = @{}
$procCache = @{}
$sysSettingsPath = ''
$lastSig = '__INIT__'
$tick = 0

while ($true) {
    try {
        Guard-Tray([TBGuard]::FindWindow("Shell_TrayWnd", $null))
        $ht = [TBGuard]::FindWindow("Shell_SecondaryTrayWnd", $null)
        while ($ht -ne [IntPtr]::Zero) {
            Guard-Tray($ht)
            $ht = [TBGuard]::FindWindowEx([IntPtr]::Zero, $ht, "Shell_SecondaryTrayWnd", $null)
        }

        $hf = [FgWatch]::GetForegroundWindow()
        $fgState = 'D'
        if ($hf -ne [IntPtr]::Zero) {
            [uint32]$wpid = 0
            [FgWatch]::GetWindowThreadProcessId($hf, [ref]$wpid) | Out-Null
            if ($wpid -ne ${selfPid}) {
                $fgSb.Clear() | Out-Null
                [FgWatch]::GetClassName($hf, $fgSb, 128) | Out-Null
                $cls = $fgSb.ToString()
                if ($cls -ne 'Progman' -and $cls -ne 'WorkerW' -and $cls -ne 'Shell_TrayWnd' -and $cls -ne 'Shell_SecondaryTrayWnd') {
                    $fgState = 'A'
                }
            } elseif ([IconExtractor]::HasVisibleExternalApp([uint32]${selfPid})) {
                $fgState = 'A'
            }
        }
        if ($fgState -ne $lastFg) {
            $lastFg = $fgState
            [Console]::Out.WriteLine("FG:$fgState")
            [Console]::Out.Flush()
        }
        if ($hf -ne [IntPtr]::Zero -and $wpid -ne ${selfPid}) {
            $hwndVal = $hf.ToInt64()
            if ($hwndVal -ne $lastFgHwnd) {
                $lastFgHwnd = $hwndVal
                [Console]::Out.WriteLine("FGHWND:$hwndVal")
                [Console]::Out.Flush()
            }
        }

        if (($tick % 8) -eq 0) {
            if ($procCache.Count -gt 180) { $procCache.Clear() }
            $items = @()
            foreach ($pair in [IconExtractor]::ListWindows()) {
                $procId = $pair[0]; $hwl = $pair[1]
                $info = $procCache[$procId]
                if (-not $info) {
                    try {
                        $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
                        if ($p) {
                            $exe = ''
                            try { if ($p.Path) { $exe = $p.Path } } catch {}
                            $info = @{ name = $p.ProcessName; exe = $exe }
                            $procCache[$procId] = $info
                            if ($p.ProcessName -eq 'SystemSettings' -and $exe) { $sysSettingsPath = $exe }
                        }
                    } catch {}
                }
                if (-not $info) { continue }
                $pname = $info.name
                if ($pname -in $skip) { continue }
                $n = $pname.ToLower()
                if ($n -like '*electron*' -or $n -like '*viziondeck*') { continue }
                $t = [IconExtractor]::GetTitle($hwl)
                if ([string]::IsNullOrEmpty($t)) { continue }
                $exe = if ($info.exe) { $info.exe } else { $pname }
                if ($n -eq 'applicationframehost' -and $t.ToLower().Contains('settings')) {
                    if (-not $sysSettingsPath) {
                        $sp = Get-Process -Name 'SystemSettings' -ErrorAction SilentlyContinue | Select-Object -First 1
                        if ($sp -and $sp.Path) { $sysSettingsPath = $sp.Path }
                    }
                    if ($sysSettingsPath) { $exe = $sysSettingsPath }
                }
                $tB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($t))
                $eB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($exe))
                $items += [PSCustomObject]@{ pid=$procId; hwnd=$hwl; title=$tB64; exe=$eB64; rawExe=$exe }
            }
            if (-not ($items | Where-Object { $_.rawExe -like '*explorer*' })) {
                $expProc = Get-Process -Name explorer -ErrorAction SilentlyContinue | Select-Object -First 1
                $expPid = if ($expProc) { [long]$expProc.Id } else { [long]0 }
                $expPath = if ($expProc -and $expProc.Path) { $expProc.Path } else { 'C:\\Windows\\explorer.exe' }
                $cab = [IconExtractor]::FindWindow('CabinetWClass', $null)
                if ($cab -ne [IntPtr]::Zero -and [IconExtractor]::IsWindowVisible($cab)) {
                    $st = [IconExtractor]::GetTitle($cab.ToInt64())
                    if (-not $st) { $st = 'File Explorer' }
                    $tB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($st))
                    $eB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($expPath))
                    $items += [PSCustomObject]@{ pid=$expPid; hwnd=$cab.ToInt64(); title=$tB64; exe=$eB64; rawExe=$expPath }
                } else {
                    try {
                        $sh = New-Object -ComObject Shell.Application
                        $wins = @($sh.Windows())
                        foreach ($sw in $wins) {
                            $shw = [long]$sw.HWND
                            if ($shw -le 0) { continue }
                            $st = [string]$sw.LocationName
                            if (-not $st) { $st = 'File Explorer' }
                            $tB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($st))
                            $eB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($expPath))
                            $items += [PSCustomObject]@{ pid=$expPid; hwnd=$shw; title=$tB64; exe=$eB64; rawExe=$expPath }
                            break
                        }
                    } catch {}
                }
            }
            $seen = @{}; $deduped = @(); $sigParts = @()
            foreach ($it in $items) {
                $k = if ($it.rawExe) { $it.rawExe.ToLower() } else { 'h' + $it.hwnd }
                if ($seen[$k]) { continue }
                $seen[$k] = 1
                $sigParts += "$($it.hwnd)|$($it.title)"
                if ($iconCache.ContainsKey($k)) {
                    $iconB64 = $iconCache[$k]
                } else {
                    $iconB64 = [IconExtractor]::GetIconBase64($it.hwnd)
                    if (-not $iconB64 -and $it.rawExe -like '*\\WindowsApps\\*') {
                        try {
                            $dir = Split-Path $it.rawExe -Parent
                            $logo = Get-ChildItem -Path $dir -Recurse -Filter '*Square44x44Logo*.png' -ErrorAction SilentlyContinue | Select-Object -First 1
                            if (-not $logo) { $logo = Get-ChildItem -Path $dir -Recurse -Filter '*AppList*.png' -ErrorAction SilentlyContinue | Select-Object -First 1 }
                            if ($logo) { $iconB64 = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($logo.FullName)) }
                        } catch {}
                    }
                    if ($iconCache.Count -gt 120) { $iconCache.Clear() }
                    $iconCache[$k] = $iconB64
                }
                $deduped += [PSCustomObject]@{ pid=$it.pid; hwnd=$it.hwnd; title=$it.title; exe=$it.exe; icon=$iconB64 }
            }
            $sig = $sigParts -join ';'
            if ($sig -ne $lastSig) {
                $lastSig = $sig
                $json = if ($deduped.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject @($deduped) -Compress -Depth 2 }
                [Console]::Out.WriteLine("APPS:$json")
                [Console]::Out.Flush()
            }
        }
    } catch {}
    if (($tick % 64) -eq 63) { try { [System.GC]::Collect(0) } catch {} }
    $tick++
    Start-Sleep -Milliseconds 180
}
`
  _win32Tmp = join(tmpdir(), `viziondeck_win32_${Date.now()}_${Math.random().toString(36).slice(2)}.ps1`)
  writeFileSync(_win32Tmp, `\uFEFF${script}`, 'utf8')
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', _win32Tmp],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
  )
  _win32Child = child
  attachWin32WatcherStdout(child, true)
}

// ─── Shared WinRT Watcher (1 PS process for Media + BT Guard + Notifications) ──
let _winrtChild: ReturnType<typeof spawn> | null = null
let _winrtTmp = ''
const _winrtMediaListeners = new Set<(m: MediaInfo | null) => void>()
const _winrtBtListeners = new Set<() => void>()
const _winrtNotifListeners = new Set<(n: { id: number; app: string; title: string; body: string }) => void>()

function maybeStopWinRTWatcher(): void {
  if (_winrtMediaListeners.size === 0 && _winrtBtListeners.size === 0 && _winrtNotifListeners.size === 0) {
    try { _winrtChild?.kill() } catch { }
    _winrtChild = null
    try { if (_winrtTmp) unlinkSync(_winrtTmp) } catch { }
    _winrtTmp = ''
  }
}

function ensureWinRTWatcher(): void {
  // Reuse the single native Rust helper when running with --with-winrt (zero PowerShell!)
  if (_win32UsingHelper && _win32Child && !_win32Child.killed) return
  if (resolveWin32HelperPath()) {
    ensureWin32Watcher()
    if (_win32UsingHelper && _win32Child && !_win32Child.killed) return
  }
  if (_winrtChild && !_winrtChild.killed) return
  const sep = '~~SEP~~'
  const script = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime 2>$null
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[Guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), ComImport]
public class MMDevEnumComW {}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDevEnumW { int N1(); [PreserveSig] int GetDefaultAudioEndpoint(int df, int r, out IMMDevW d); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDevW {
    [PreserveSig] int Activate(ref Guid iid, int cls, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    int N2();
    [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
}
[Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IASessMgr2W { int N1(); int N2(); [PreserveSig] int GetSessionEnumerator(out IASessEnumW e); }
[Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IASessEnumW { [PreserveSig] int GetCount(out int c); [PreserveSig] int GetSession(int i, out IASessCtrlW s); }
[Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IASessCtrlW { [PreserveSig] int GetState(out int st); }
[Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IASessCtrl2W {
    [PreserveSig] int GetState(out int st);
    int N1(); int N2(); int N3(); int N4(); int N5(); int N6(); int N7(); int N8();
    [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s);
    [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s);
    [PreserveSig] int GetProcessId(out uint pid);
}
[Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAMeterW { [PreserveSig] int GetPeakValue(out float pk); }
public class AudioCheckW {
    public static string GetDefaultRenderId() {
        try {
            var e = (IMMDevEnumW)(new MMDevEnumComW());
            IMMDevW dev; if (e.GetDefaultAudioEndpoint(0, 1, out dev) != 0 || dev == null) return "";
            string id; if (dev.GetId(out id) == 0 && id != null) return id;
        } catch {}
        return "";
    }
    public static bool IsPlaying(string[] names) {
        try {
            var e = (IMMDevEnumW)(new MMDevEnumComW());
            IMMDevW dev; if (e.GetDefaultAudioEndpoint(0, 1, out dev) != 0 || dev == null) return false;
            Guid iid = typeof(IASessMgr2W).GUID; object mo;
            if (dev.Activate(ref iid, 23, IntPtr.Zero, out mo) != 0 || mo == null) return false;
            IASessEnumW se; if (((IASessMgr2W)mo).GetSessionEnumerator(out se) != 0 || se == null) return false;
            int cnt; se.GetCount(out cnt);
            for (int i = 0; i < cnt; i++) {
                IASessCtrlW c; if (se.GetSession(i, out c) != 0 || c == null) continue;
                int st = 0; c.GetState(out st); if (st != 1) continue;
                var c2 = c as IASessCtrl2W; if (c2 == null) continue;
                uint pid = 0; c2.GetProcessId(out pid); if (pid == 0) continue;
                try {
                    string pn = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant();
                    bool hit = false; foreach (var n in names) { if (pn.Contains(n)) { hit = true; break; } }
                    if (!hit) continue;
                    var m = c as IAMeterW;
                    if (m != null) { float pk = 0; m.GetPeakValue(out pk); if (pk > 0.0001f) return true; }
                    else return true;
                } catch {}
            }
        } catch {}
        return false;
    }
}
'@ -IgnoreWarnings 2>$null
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType=WindowsRuntime] | Out-Null
[Windows.Devices.Radios.Radio, Windows.Devices.Radios, ContentType=WindowsRuntime] | Out-Null
[Windows.UI.Notifications.Management.UserNotificationListener, Windows.UI.Notifications, ContentType=WindowsRuntime] | Out-Null
[Windows.UI.Notifications.Management.UserNotificationListenerAccessStatus, Windows.UI.Notifications, ContentType=WindowsRuntime] | Out-Null
[Windows.UI.Notifications.NotificationKinds, Windows.UI.Notifications, ContentType=WindowsRuntime] | Out-Null
$asTaskM = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and
    $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq ('IAsyncOperation' + [char]96 + '1')
})[0]
function WinRTAwait($op, $T) {
    $t = $asTaskM.MakeGenericMethod($T).Invoke($null, @($op))
    if ($t.Wait(2500)) { return $t.Result }
    return $null
}
function Read-Thumb($props) {
    try {
        if (-not $props.Thumbnail) { return '' }
        $st = WinRTAwait ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
        if (-not $st) { return '' }
        $ns = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($st.GetInputStreamAt(0))
        $ms = New-Object System.IO.MemoryStream
        $ns.CopyTo($ms)
        $b64 = if ($ms.Length -gt 0) { [Convert]::ToBase64String($ms.ToArray()) } else { '' }
        $ms.Dispose(); $ns.Dispose(); $st.Dispose()
        return $b64
    } catch { return '' }
}
function Get-BtState {
    try {
        $radios = WinRTAwait ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
        if (-not $radios) { return '' }
        $bt = $radios | Where-Object { $_.Kind -eq 'Bluetooth' } | Select-Object -First 1
        if ($bt) { return [string]$bt.State }
    } catch {}
    return ''
}
function Pause-PlayingMedia($m) {
    $paused = $false
    try {
        if ($m) {
            foreach ($s in @($m.GetSessions())) {
                if (-not $s) { continue }
                $pb = $s.GetPlaybackInfo()
                if ($pb.PlaybackStatus -eq [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackStatus]::Playing) {
                    WinRTAwait ($s.TryPauseAsync()) ([bool]) | Out-Null
                    $paused = $true
                }
            }
        }
    } catch {}
    return $paused
}

$mgr = WinRTAwait ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$thumbCache = @{}
$lastBt = Get-BtState
$lastAudio = [AudioCheckW]::GetDefaultRenderId()
$btOnWindowUntil = 0

$notifListener = [Windows.UI.Notifications.Management.UserNotificationListener]::Current
$notifAcc = WinRTAwait ($notifListener.RequestAccessAsync()) ([Windows.UI.Notifications.Management.UserNotificationListenerAccessStatus])
$notifAllowed = ($notifAcc -eq [Windows.UI.Notifications.Management.UserNotificationListenerAccessStatus]::Allowed)
$notifSeen = @{}
if ($notifAllowed) {
    try {
        $initN = WinRTAwait ($notifListener.GetNotificationsAsync([Windows.UI.Notifications.NotificationKinds]::Toast)) ([System.Collections.Generic.IReadOnlyList[Windows.UI.Notifications.UserNotification]])
        foreach ($n in $initN) { $notifSeen[[string]$n.Id] = $true }
    } catch {}
}

$tick = 0
while ($true) {
    try {
        if (-not $mgr) {
            $mgr = WinRTAwait ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
        }

        # BT / Audio guard (every 450ms)
        $bt = Get-BtState
        $audio = [AudioCheckW]::GetDefaultRenderId()
        $btChanged = ($bt -and $lastBt -and $bt -ne $lastBt)
        $audioChanged = ($audio -and $lastAudio -and $audio -ne $lastAudio)
        if ($btChanged -and $bt -eq 'On') {
            $btOnWindowUntil = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + 12000
        }
        if ($bt) { $lastBt = $bt }
        if ($audio) { $lastAudio = $audio }
        $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $inBtWin = ($nowMs -lt $btOnWindowUntil)
        if ($btChanged -or ($audioChanged -and $inBtWin)) {
            $didPause = Pause-PlayingMedia $mgr
            if ($audioChanged -and $inBtWin) {
                Start-Sleep -Milliseconds 500
                if (Pause-PlayingMedia $mgr) { $didPause = $true }
            }
            if ($didPause) {
                [Console]::Out.WriteLine('BT:PAUSED')
                [Console]::Out.Flush()
            }
        }

        # Media + Notifications (every ~1350ms)
        if (($tick % 3) -eq 0) {
            $sessions = if ($mgr) { @($mgr.GetSessions()) } else { @() }
            $curr = if ($mgr) { $mgr.GetCurrentSession() } else { $null }
            if ($curr) { $sessions = @($curr) + @($sessions | Where-Object { $_.SourceAppUserModelId -ne $curr.SourceAppUserModelId }) }

            $best = $null; $bestSession = $null; $bestProps = $null
            foreach ($s in $sessions) {
                if (-not $s) { continue }
                try {
                    $pb = $s.GetPlaybackInfo()
                    $isPlay = $pb.PlaybackStatus -eq [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackStatus]::Playing
                    $props = WinRTAwait ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
                    $t = if ($props.Title) { $props.Title.Trim() } else { '' }
                    if (-not $t) { continue }
                    $a = if ($props.Artist) { $props.Artist.Trim() } else { '' }
                    $al = if ($props.AlbumTitle) { $props.AlbumTitle.Trim() } else { '' }
                    if ($isPlay) { $best = @{ t=$t; a=$a; al=$al; p=$true }; $bestSession = $s; $bestProps = $props; break }
                    if (-not $best) { $best = @{ t=$t; a=$a; al=$al; p=$false }; $bestSession = $s; $bestProps = $props }
                } catch {}
            }

            $dur = 0; $pos = 0; $art = ''
            if ($best -and $bestSession) {
                try {
                    $tl = $bestSession.GetTimelineProperties()
                    if ($tl) {
                        $dur = [Math]::Max(0, [int]$tl.EndTime.TotalSeconds)
                        $rawPos = $tl.Position.TotalSeconds
                        if ($best.p -and $tl.LastUpdatedTime.Year -gt 2000) {
                            $elapsed = ([DateTimeOffset]::Now - $tl.LastUpdatedTime).TotalSeconds
                            if ($elapsed -gt 0 -and $elapsed -lt 3600) {
                                $rawPos = if ($dur -gt 0) { [Math]::Min($dur, $rawPos + $elapsed) } else { $rawPos + $elapsed }
                            }
                        }
                        $pos = [Math]::Max(0, [int]$rawPos)
                    }
                } catch {}
                $tk = ($best.t + '|' + $best.a).ToLower()
                if ($thumbCache.ContainsKey($tk)) { $art = $thumbCache[$tk] }
                elseif ($bestProps) {
                    $art = Read-Thumb $bestProps
                    if ($art) {
                        if ($thumbCache.Count -gt 30) { $thumbCache.Clear() }
                        $thumbCache[$tk] = $art
                    }
                }
            }

            if (-not $best -or -not $best.p) {
                $feishinAudio = [AudioCheckW]::IsPlaying(@('feishin','mpv'))
                $fp = Get-Process -Name 'Feishin' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -and $_.MainWindowTitle.Trim() -ne 'Feishin' } | Select-Object -First 1
                if ($fp) {
                    $rawWt = $fp.MainWindowTitle.Trim()
                    $wt = $rawWt -replace '^(?:\\s*(?:\\(Paused\\)|\\(Playing\\)|\\[Paused\\]|\\[Playing\\]|\\(\\d+\\s*/\\s*\\d+\\)|[▶⏸⏹♫♪]))+\\s*', ''
                    $wt = $wt -replace '\\s*[-–—]\\s*Feishin\\s*$', ''
                    if ($wt -and $wt -ne 'Feishin') {
                        $parts = $wt -split '\\s+[-–—]\\s+', 2
                        $best = @{ t = $parts[0].Trim(); a = if ($parts.Count -gt 1) { $parts[1].Trim() } else { '' }; al = ''; p = $feishinAudio }
                        $dur = 0; $pos = 0; $art = ''
                    }
                } elseif ($best -and $feishinAudio) {
                    $best.p = $true
                }
            }

            if (-not $best) {
                [Console]::Out.WriteLine('MEDIA:NULL')
            } else {
                [Console]::Out.WriteLine('MEDIA:' + $best.t + '~~SEP~~' + $best.a + '~~SEP~~' + $best.al + '~~SEP~~' + $best.p + '~~SEP~~' + $dur + '~~SEP~~' + $pos + '~~SEP~~' + $art)
            }

            if ($notifAllowed) {
                try {
                    $nList = WinRTAwait ($notifListener.GetNotificationsAsync([Windows.UI.Notifications.NotificationKinds]::Toast)) ([System.Collections.Generic.IReadOnlyList[Windows.UI.Notifications.UserNotification]])
                    foreach ($n in $nList) {
                        $id = [string]$n.Id
                        if ($notifSeen.ContainsKey($id)) { continue }
                        $notifSeen[$id] = $true
                        $appName = ''
                        try { $appName = [string]$n.AppInfo.DisplayInfo.DisplayName } catch {}
                        $texts = @()
                        try {
                            $binding = $n.Notification.Visual.GetBinding('ToastGeneric')
                            if ($binding) {
                                foreach ($el in $binding.GetTextElements()) {
                                    if ($el.Text) { $texts += $el.Text.Trim() }
                                }
                            }
                        } catch {}
                        $title = if ($texts.Count -gt 0) { $texts[0] } else { $appName }
                        $body  = if ($texts.Count -gt 1) { ($texts[1..($texts.Count-1)] -join ' - ') } else { '' }
                        if (-not $title -and -not $body) { continue }
                        $obj = [PSCustomObject]@{
                            id    = [int]$n.Id
                            app   = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($appName))
                            title = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($title))
                            body  = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($body))
                        }
                        [Console]::Out.WriteLine('NOTIF:' + ($obj | ConvertTo-Json -Compress))
                    }
                } catch {}
            }
            [Console]::Out.Flush()
        }
    } catch {}
    if (($tick % 30) -eq 29) { try { [System.GC]::Collect(0) } catch {} }
    $tick++
    Start-Sleep -Milliseconds 450
}
`
  _winrtTmp = join(tmpdir(), `viziondeck_winrt_${Date.now()}_${Math.random().toString(36).slice(2)}.ps1`)
  writeFileSync(_winrtTmp, `\uFEFF${script}`, 'utf8')
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', _winrtTmp],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
  )
  _winrtChild = child
  let buf = ''
  child.stdout?.on('data', (d: Buffer) => {
    buf += d.toString('utf8')
    const lines = buf.split(/\r?\n/)
    buf = lines.pop() ?? ''
    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line) continue
      if (line === 'BT:PAUSED') {
        for (const fn of _winrtBtListeners) { try { fn() } catch { } }
      } else if (line.startsWith('MEDIA:')) {
        const payload = line.slice(6)
        parseMediaLine(payload, sep).then((m) => {
          for (const fn of _winrtMediaListeners) { try { fn(m) } catch { } }
        }).catch(() => {})
      } else if (line.startsWith('NOTIF:')) {
        try {
          const p = JSON.parse(line.slice(6))
          const notif = {
            id: Number(p.id) || Date.now(),
            app:   p.app   ? Buffer.from(String(p.app),   'base64').toString('utf8') : '',
            title: p.title ? Buffer.from(String(p.title), 'base64').toString('utf8') : '',
            body:  p.body  ? Buffer.from(String(p.body),  'base64').toString('utf8') : '',
          }
          for (const fn of _winrtNotifListeners) { try { fn(notif) } catch { } }
        } catch { /* ignore */ }
      }
    }
  })
  child.on('close', () => {
    try { if (_winrtTmp) unlinkSync(_winrtTmp) } catch { }
    _winrtTmp = ''
    if (_winrtChild === child) _winrtChild = null
  })
  child.on('error', () => {
    try { if (_winrtTmp) unlinkSync(_winrtTmp) } catch { }
    _winrtTmp = ''
    if (_winrtChild === child) _winrtChild = null
  })
}

// ─── Native bridge ────────────────────────────────────────────────────────────

export const native = {

  // ── Taskbar hide/show via SHAppBarMessage + ShowWindow ────────────────────
  hideWindowsTaskbar(): void {
    // Only SW_HIDE — do NOT set auto-hide via SHAppBarMessage(lParam=1)
    // because auto-hide causes Windows to pop it back up on mouse-to-bottom-edge.
    const script = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime 2>$null
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class TBHide {
    [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string w);
    [DllImport("user32.dll")] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string w);
    [DllImport("user32.dll")] public static extern bool   ShowWindow(IntPtr h, int n);
    [DllImport("user32.dll")] public static extern bool   SetWindowPos(IntPtr h, IntPtr i, int x,int y,int cx,int cy, uint f);
    [DllImport("user32.dll")] public static extern int    GetWindowLong(IntPtr h, int idx);
    [DllImport("user32.dll")] public static extern int    SetWindowLong(IntPtr h, int idx, int val);
    [DllImport("user32.dll")] public static extern bool   SetLayeredWindowAttributes(IntPtr h, uint k, byte a, uint f);
}
'@ -IgnoreWarnings 2>\$null
function Hide-Tray(\$h) {
    if (\$h -eq [IntPtr]::Zero) { return }
    \$ex = [TBHide]::GetWindowLong(\$h, -20)
    [TBHide]::SetWindowLong(\$h, -20, \$ex -bor 0x80000 -bor 0x20) | Out-Null
    [TBHide]::SetLayeredWindowAttributes(\$h, 0, 0, 2) | Out-Null
    [TBHide]::ShowWindow(\$h, 0) | Out-Null
    # Also move off-screen as belt-and-suspenders
    [TBHide]::SetWindowPos(\$h, [IntPtr]::Zero, 0, 9999, 0, 0, 0x0001 -bor 0x0002 -bor 0x0010) | Out-Null
}
Hide-Tray([TBHide]::FindWindow("Shell_TrayWnd", \$null))
\$h = [TBHide]::FindWindow("Shell_SecondaryTrayWnd", \$null)
while (\$h -ne [IntPtr]::Zero) {
    Hide-Tray(\$h)
    \$h = [TBHide]::FindWindowEx([IntPtr]::Zero, \$h, "Shell_SecondaryTrayWnd", \$null)
}
`
    void runPS(script, 4000)
  },

  showWindowsTaskbar(): void {
    // Stop the Rust helper first so guard_all_trays() can never re-hide Shell_TrayWnd right after restoring it.
    if (_win32Child) {
      const child = _win32Child
      _win32Child = null
      child.stdin?.on('error', () => {})
      try { child.stdin?.end('restore-taskbar\nquit\n') } catch { }
      try { child.kill() } catch { }
    }
    const script = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime 2>$null
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class TBShow {
    [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string w);
    [DllImport("user32.dll")] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string w);
    [DllImport("user32.dll")] public static extern bool   ShowWindow(IntPtr h, int n);
    [DllImport("user32.dll")] public static extern int    GetWindowLong(IntPtr h, int idx);
    [DllImport("user32.dll")] public static extern int    SetWindowLong(IntPtr h, int idx, int val);
    [DllImport("user32.dll")] public static extern bool   SetLayeredWindowAttributes(IntPtr h, uint k, byte a, uint f);
}
'@ -IgnoreWarnings 2>\$null
function Show-Tray(\$h) {
    if (\$h -eq [IntPtr]::Zero) { return }
    [TBShow]::SetLayeredWindowAttributes(\$h, 0, 255, 2) | Out-Null
    \$ex = [TBShow]::GetWindowLong(\$h, -20)
    [TBShow]::SetWindowLong(\$h, -20, \$ex -band (-bnot (0x80000 -bor 0x20))) | Out-Null
    [TBShow]::ShowWindow(\$h, 1) | Out-Null
}
Show-Tray([TBShow]::FindWindow("Shell_TrayWnd", \$null))
\$h = [TBShow]::FindWindow("Shell_SecondaryTrayWnd", \$null)
while (\$h -ne [IntPtr]::Zero) {
    Show-Tray(\$h)
    \$h = [TBShow]::FindWindowEx([IntPtr]::Zero, \$h, "Shell_SecondaryTrayWnd", \$null)
}
`
    runPSSync(script)
  },

  /**
   * Single persistent PowerShell watcher that compiles TBGuard ONCE and hides
   * Shell_TrayWnd / Shell_SecondaryTrayWnd whenever Windows restores them
   * (e.g. on Bluetooth/audio device connect/disconnect) with zero spawn overhead.
   */
  startTaskbarGuard(): () => void {
    _win32TbCount++
    ensureWin32Watcher()
    let stopped = false
    return () => {
      if (stopped) return
      stopped = true
      _win32TbCount = Math.max(0, _win32TbCount - 1)
      maybeStopWin32Watcher()
    }
  },

  // ── Running windows with real icons (EnumWindows) ───────────────────────
  async getRunningApps(): Promise<AppInfo[]> {
    if (_lastWin32Apps !== null) return _lastWin32Apps
    ensureWin32Watcher()
    if (_win32Child) return []
    const script = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public class IconExtractor {
    public delegate bool EnumWinProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWinProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
    [DllImport("user32.dll", EntryPoint="GetWindowLongW")] public static extern int GetWindowLong32(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);
    [DllImport("user32.dll")] public static extern IntPtr FindWindow(string cls, string win);
    [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out IntPtr lpdwResult);
    [DllImport("user32.dll", EntryPoint="GetClassLongPtrW")] public static extern IntPtr GetClassLongPtr64(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll", EntryPoint="GetClassLongW")] public static extern uint GetClassLong32(IntPtr hWnd, int nIndex);

    public static IntPtr GetClassIcon(IntPtr hWnd, int idx) {
        if (IntPtr.Size == 8) return GetClassLongPtr64(hWnd, idx);
        return new IntPtr(GetClassLong32(hWnd, idx));
    }

    public static bool HasVisibleExternalApp(uint selfPid) {
        bool found = false;
        EnumWindows((h, l) => {
            if (!IsWindowVisible(h) || IsIconic(h)) return true;
            if (GetWindowTextLength(h) == 0) return true;
            var cls = new StringBuilder(128);
            GetClassName(h, cls, 128);
            string c = cls.ToString();
            if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd" || c == "Windows.UI.Core.CoreWindow") return true;
            if (c != "CabinetWClass" && c != "ExploreWClass") {
                if (GetWindow(h, 4) != IntPtr.Zero) return true;
                int ex = GetWindowLong32(h, -20);
                if ((ex & 0x80) != 0 && (ex & 0x40000) == 0) return true;
            }
            int cloaked = 0;
            DwmGetWindowAttribute(h, 14, out cloaked, 4);
            if (cloaked != 0) return true;
            uint procId = 0;
            GetWindowThreadProcessId(h, out procId);
            if (procId != 0 && procId != selfPid) { found = true; return false; }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    public static List<long[]> ListWindows() {
        var res = new List<long[]>();
        EnumWindows((h, l) => {
            if (!IsWindowVisible(h)) return true;
            if (GetWindowTextLength(h) == 0) return true;
            var cls = new StringBuilder(128);
            GetClassName(h, cls, 128);
            string c = cls.ToString();
            if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd" || c == "Windows.UI.Core.CoreWindow") return true;
            if (c != "CabinetWClass" && c != "ExploreWClass") {
                if (GetWindow(h, 4) != IntPtr.Zero) return true;
                int ex = GetWindowLong32(h, -20);
                if ((ex & 0x80) != 0 && (ex & 0x40000) == 0) return true;
                int cloaked = 0;
                DwmGetWindowAttribute(h, 14, out cloaked, 4);
                if (cloaked != 0) return true;
            }
            uint procId = 0;
            GetWindowThreadProcessId(h, out procId);
            res.Add(new long[] { (long)procId, h.ToInt64() });
            return true;
        }, IntPtr.Zero);
        return res;
    }

    public static string GetTitle(long hwndVal) {
        var sb = new StringBuilder(512);
        GetWindowText(new IntPtr(hwndVal), sb, 512);
        return sb.ToString();
    }

    public static string GetIconBase64(long hwndVal) {
        IntPtr hWnd = new IntPtr(hwndVal);
        IntPtr hIcon = IntPtr.Zero;
        SendMessageTimeout(hWnd, 0x007F, new IntPtr(1), IntPtr.Zero, 2, 100, out hIcon);
        if (hIcon == IntPtr.Zero) SendMessageTimeout(hWnd, 0x007F, new IntPtr(2), IntPtr.Zero, 2, 100, out hIcon);
        if (hIcon == IntPtr.Zero) SendMessageTimeout(hWnd, 0x007F, IntPtr.Zero, IntPtr.Zero, 2, 100, out hIcon);
        if (hIcon == IntPtr.Zero) hIcon = GetClassIcon(hWnd, -14);
        if (hIcon == IntPtr.Zero) hIcon = GetClassIcon(hWnd, -34);
        if (hIcon == IntPtr.Zero) return "";
        try {
            using (Icon ic = Icon.FromHandle(hIcon))
            using (Bitmap bmp = ic.ToBitmap())
            using (MemoryStream ms = new MemoryStream()) {
                bmp.Save(ms, ImageFormat.Png);
                return Convert.ToBase64String(ms.ToArray());
            }
        } catch { return ""; }
    }
}
'@ -IgnoreWarnings 2>$null

$skip = 'TextInputHost','SearchHost','ShellExperienceHost','StartMenuExperienceHost','LockApp','LogonUI','ScreenClippingHost','Video.UI','msedgewebview2'
$procMap = @{}
$sysSettingsPath = ''
foreach ($p in (Get-Process -ErrorAction SilentlyContinue)) {
    $exe = ''
    try { if ($p.Path) { $exe = $p.Path } } catch {}
    $procMap[[long]$p.Id] = @{ name = $p.ProcessName; exe = $exe }
    if ($p.ProcessName -eq 'SystemSettings' -and $exe) { $sysSettingsPath = $exe }
}

$items = @()
foreach ($pair in [IconExtractor]::ListWindows()) {
    $procId = $pair[0]; $hwl = $pair[1]
    $info = $procMap[$procId]
    if (-not $info) { continue }
    $pname = $info.name
    if ($pname -in $skip) { continue }
    $n = $pname.ToLower()
    if ($n -like '*electron*' -or $n -like '*viziondeck*') { continue }
    $t = [IconExtractor]::GetTitle($hwl)
    if ([string]::IsNullOrEmpty($t)) { continue }
    $exe = if ($info.exe) { $info.exe } else { $pname }
    if ($n -eq 'applicationframehost' -and $t.ToLower().Contains('settings') -and $sysSettingsPath) {
        $exe = $sysSettingsPath
    }
    $tB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($t))
    $eB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($exe))
    $items += [PSCustomObject]@{ pid=$procId; hwnd=$hwl; title=$tB64; exe=$eB64; rawExe=$exe }
}
if (-not ($items | Where-Object { $_.rawExe -like '*explorer*' })) {
    $expProc = Get-Process -Name explorer -ErrorAction SilentlyContinue | Select-Object -First 1
    $expPid = if ($expProc) { [long]$expProc.Id } else { [long]0 }
    $expPath = if ($expProc -and $expProc.Path) { $expProc.Path } else { 'C:\\Windows\\explorer.exe' }
    $cab = [IconExtractor]::FindWindow('CabinetWClass', $null)
    if ($cab -ne [IntPtr]::Zero -and [IconExtractor]::IsWindowVisible($cab)) {
        $st = [IconExtractor]::GetTitle($cab.ToInt64())
        if (-not $st) { $st = 'File Explorer' }
        $tB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($st))
        $eB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($expPath))
        $items += [PSCustomObject]@{ pid=$expPid; hwnd=$cab.ToInt64(); title=$tB64; exe=$eB64; rawExe=$expPath }
    } else {
        try {
            $sh = New-Object -ComObject Shell.Application
            $wins = @($sh.Windows())
            foreach ($sw in $wins) {
                $shw = [long]$sw.HWND
                if ($shw -le 0) { continue }
                $st = [string]$sw.LocationName
                if (-not $st) { $st = 'File Explorer' }
                $tB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($st))
                $eB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($expPath))
                $items += [PSCustomObject]@{ pid=$expPid; hwnd=$shw; title=$tB64; exe=$eB64; rawExe=$expPath }
                break
            }
        } catch {}
    }
}
$seen = @{}; $deduped = @()
foreach ($it in $items) {
    $k = if ($it.rawExe) { $it.rawExe.ToLower() } else { 'h' + $it.hwnd }
    if ($seen[$k]) { continue }
    $seen[$k] = 1
    $iconB64 = [IconExtractor]::GetIconBase64($it.hwnd)
    if (-not $iconB64 -and $it.rawExe -like '*\\WindowsApps\\*') {
        try {
            $dir = Split-Path $it.rawExe -Parent
            $logo = Get-ChildItem -Path $dir -Recurse -Filter '*Square44x44Logo*.png' -ErrorAction SilentlyContinue | Select-Object -First 1
            if (-not $logo) { $logo = Get-ChildItem -Path $dir -Recurse -Filter '*AppList*.png' -ErrorAction SilentlyContinue | Select-Object -First 1 }
            if ($logo) { $iconB64 = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($logo.FullName)) }
        } catch {}
    }
    $deduped += [PSCustomObject]@{ pid=$it.pid; hwnd=$it.hwnd; title=$it.title; exe=$it.exe; icon=$iconB64 }
}
if ($deduped.Count -eq 0) { Write-Output '[]'; exit }
ConvertTo-Json -InputObject @($deduped) -Compress -Depth 2
`
    const out = await runPS(script, 12_000)
    return decodeRunningApps((out ?? '').trim(), true)
  },

  watchRunningApps(onApps: (apps: AppInfo[]) => void): () => void {
    _win32AppsListeners.add(onApps)
    ensureWin32Watcher()
    if (_lastWin32Apps !== null) {
      try { onApps(_lastWin32Apps) } catch { }
    }
    return () => {
      _win32AppsListeners.delete(onApps)
      maybeStopWin32Watcher()
    }
  },

  getAppIcon(_hwnd: number): string {
    return tryAddon()?.getAppIcon?.(_hwnd) ?? ''
  },

  // ── Bring window to foreground ────────────────────────────────────────────
  // Uses SwitchToThisWindow which works for both Win32 AND UWP (e.g. Windows Settings)
  focusWindow(hwnd: number): Promise<void> {
    const hNum = Math.trunc(hwnd)
    const script = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime 2>$null
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class WinUtil {
    [DllImport("user32.dll")] public static extern uint  GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] public static extern bool  IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool  IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern bool  ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] public static extern void  SwitchToThisWindow(IntPtr h, bool altTab);
    [DllImport("user32.dll")] public static extern bool  SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool  BringWindowToTop(IntPtr h);
    [DllImport("user32.dll")] public static extern bool  AllowSetForegroundWindow(uint pid);
    [DllImport("user32.dll")] public static extern bool  IsWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern void  keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
'@ -IgnoreWarnings 2>$null
$h=[IntPtr][long]'${hNum}'
if(-not [WinUtil]::IsWindow($h)){exit}
# Simulate Alt keypress — this resets Windows foreground lock (works for all app types)
[WinUtil]::keybd_event(0x12,0,0,[UIntPtr]::Zero)
[WinUtil]::keybd_event(0x12,0,2,[UIntPtr]::Zero)
Start-Sleep -Milliseconds 50
# Restore if minimised
if([WinUtil]::IsIconic($h)){[WinUtil]::ShowWindow($h,9)|Out-Null;Start-Sleep -Milliseconds 150}
# SwitchToThisWindow — works on UWP apps (Settings, Store, Calculator, etc.)
[WinUtil]::SwitchToThisWindow($h,$true)
Start-Sleep -Milliseconds 80
# Belt-and-suspenders
$pid=[uint32]0
[WinUtil]::GetWindowThreadProcessId($h,[ref]$pid)|Out-Null
[WinUtil]::AllowSetForegroundWindow($pid)|Out-Null
[WinUtil]::BringWindowToTop($h)|Out-Null
[WinUtil]::SetForegroundWindow($h)|Out-Null
if($pid -gt 0){
    try{ $wsh=New-Object -ComObject WScript.Shell; $wsh.AppActivate([int]$pid)|Out-Null }catch{}
}
`
    const tmp = join(tmpdir(), `viziondeck_focus_${Date.now()}.ps1`)
    writeFileSync(tmp, `\uFEFF${script}`, 'utf8')
    return new Promise<void>(resolve => {
      const child = spawn('powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmp],
        { windowsHide: true }
      )
      child.on('close', () => { try { unlinkSync(tmp) } catch { }; resolve() })
      child.on('error', () => { try { unlinkSync(tmp) } catch { }; resolve() })
      setTimeout(() => { try { child.kill() } catch { }; resolve() }, 5000)
    })
  },

  // ── SMTC via WinRT extension methods (confirmed working in PS 5.1) ───────────
  async getCurrentMedia(): Promise<MediaInfo | null> {
    const sep = '~~SEP~~'
    const script = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime 2>$null
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[Guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), ComImport]
public class MMDevEnumCom {}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDevEnum { int N1(); [PreserveSig] int GetDefaultAudioEndpoint(int df, int r, out IMMDev d); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDev { [PreserveSig] int Activate(ref Guid iid, int cls, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IASessMgr2 { int N1(); int N2(); [PreserveSig] int GetSessionEnumerator(out IASessEnum e); }
[Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IASessEnum { [PreserveSig] int GetCount(out int c); [PreserveSig] int GetSession(int i, out IASessCtrl s); }
[Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IASessCtrl { [PreserveSig] int GetState(out int st); }
[Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IASessCtrl2 {
    [PreserveSig] int GetState(out int st);
    int N1(); int N2(); int N3(); int N4(); int N5(); int N6(); int N7(); int N8();
    [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s);
    [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s);
    [PreserveSig] int GetProcessId(out uint pid);
}
[Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAMeter { [PreserveSig] int GetPeakValue(out float pk); }
public class AudioCheck {
    public static bool IsPlaying(string[] names) {
        try {
            var e = (IMMDevEnum)(new MMDevEnumCom());
            IMMDev dev; if (e.GetDefaultAudioEndpoint(0, 1, out dev) != 0 || dev == null) return false;
            Guid iid = typeof(IASessMgr2).GUID; object mo;
            if (dev.Activate(ref iid, 23, IntPtr.Zero, out mo) != 0 || mo == null) return false;
            IASessEnum se; if (((IASessMgr2)mo).GetSessionEnumerator(out se) != 0 || se == null) return false;
            int cnt; se.GetCount(out cnt);
            for (int i = 0; i < cnt; i++) {
                IASessCtrl c; if (se.GetSession(i, out c) != 0 || c == null) continue;
                int st = 0; c.GetState(out st); if (st != 1) continue;
                var c2 = c as IASessCtrl2; if (c2 == null) continue;
                uint pid = 0; c2.GetProcessId(out pid); if (pid == 0) continue;
                try {
                    string pn = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant();
                    bool hit = false; foreach (var n in names) { if (pn.Contains(n)) { hit = true; break; } }
                    if (!hit) continue;
                    var m = c as IAMeter;
                    if (m != null) { float pk = 0; m.GetPeakValue(out pk); if (pk > 0.0001f) return true; }
                    else return true;
                } catch {}
            }
        } catch {}
        return false;
    }
}
'@ -IgnoreWarnings 2>$null
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime] | Out-Null
[Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType=WindowsRuntime] | Out-Null
$asTaskM = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and
    $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq ('IAsyncOperation' + [char]96 + '1')
})[0]
function WinRTAwait($op, $T) {
    $t = $asTaskM.MakeGenericMethod($T).Invoke($null, @($op))
    $t.Wait(8000) | Out-Null; return $t.Result
}
function Read-Thumb($props) {
    try {
        if (-not $props.Thumbnail) { return '' }
        $st = WinRTAwait ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
        if (-not $st) { return '' }
        $ns = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($st.GetInputStreamAt(0))
        $ms = New-Object System.IO.MemoryStream
        $ns.CopyTo($ms)
        $b64 = if ($ms.Length -gt 0) { [Convert]::ToBase64String($ms.ToArray()) } else { '' }
        $ms.Dispose(); $ns.Dispose(); $st.Dispose()
        return $b64
    } catch { return '' }
}
try {
    $mgr = WinRTAwait ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
    $sessions = @($mgr.GetSessions())
    $curr = $mgr.GetCurrentSession()
    if ($curr) { $sessions = @($curr) + @($sessions | Where-Object { $_.SourceAppUserModelId -ne $curr.SourceAppUserModelId }) }

    $best = $null
    $bestSession = $null
    $bestProps = $null
    foreach ($s in $sessions) {
        if (-not $s) { continue }
        try {
            $pb = $s.GetPlaybackInfo()
            $isPlay = $pb.PlaybackStatus -eq [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackStatus]::Playing
            $props = WinRTAwait ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
            $t = if ($props.Title) { $props.Title.Trim() } else { '' }
            if (-not $t) { continue }
            $a = if ($props.Artist) { $props.Artist.Trim() } else { '' }
            $al = if ($props.AlbumTitle) { $props.AlbumTitle.Trim() } else { '' }
            if ($isPlay) {
                $best = @{ t = $t; a = $a; al = $al; p = $true }
                $bestSession = $s
                $bestProps = $props
                break
            }
            if (-not $best) {
                $best = @{ t = $t; a = $a; al = $al; p = $false }
                $bestSession = $s
                $bestProps = $props
            }
        } catch {}
    }

    $dur = 0; $pos = 0; $art = ''
    if ($best -and $bestSession) {
        try {
            $tl = $bestSession.GetTimelineProperties()
            if ($tl) {
                $dur = [Math]::Max(0, [int]$tl.EndTime.TotalSeconds)
                $rawPos = $tl.Position.TotalSeconds
                if ($best.p -and $tl.LastUpdatedTime.Year -gt 2000) {
                    $elapsed = ([DateTimeOffset]::Now - $tl.LastUpdatedTime).TotalSeconds
                    if ($elapsed -gt 0 -and $elapsed -lt 3600) {
                        $rawPos = if ($dur -gt 0) { [Math]::Min($dur, $rawPos + $elapsed) } else { $rawPos + $elapsed }
                    }
                }
                $pos = [Math]::Max(0, [int]$rawPos)
            }
        } catch {}
        if ($bestProps) { $art = Read-Thumb $bestProps }
    }

    # Fallback: if no SMTC session is actively playing, check Feishin window title + real Core Audio peak
    if (-not $best -or -not $best.p) {
        $feishinAudio = [AudioCheck]::IsPlaying(@('feishin','mpv'))
        $fp = Get-Process -Name 'Feishin' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -and $_.MainWindowTitle.Trim() -ne 'Feishin' } | Select-Object -First 1
        if ($fp) {
            $rawWt = $fp.MainWindowTitle.Trim()
            $isFeishinPlay = $feishinAudio
            $wt = $rawWt -replace '^(?:\s*(?:\(Paused\)|\(Playing\)|\[Paused\]|\[Playing\]|\(\d+\s*/\s*\d+\)|[▶⏸⏹♫♪]))+\s*', ''
            $wt = $wt -replace '\s*[-–—]\s*Feishin\s*$', ''
            if ($wt -and $wt -ne 'Feishin') {
                $parts = $wt -split '\s+[-–—]\s+', 2
                $ft = $parts[0].Trim()
                $fa = if ($parts.Count -gt 1) { $parts[1].Trim() } else { '' }
                $best = @{ t = $ft; a = $fa; al = ''; p = $isFeishinPlay }
                $dur = 0; $pos = 0; $art = ''
            }
        } elseif ($best -and $feishinAudio) {
            $best.p = $true
        }
    }

    if (-not $best) { Write-Output 'NULL'; exit }
    Write-Output ($best.t + '~~SEP~~' + $best.a + '~~SEP~~' + $best.al + '~~SEP~~' + $best.p + '~~SEP~~' + $dur + '~~SEP~~' + $pos + '~~SEP~~' + $art)
} catch { Write-Output 'NULL' }
`
    const out = await runPS(script, 12_000)
    return parseMediaLine(out, sep)
  },

  watchMedia(onMedia: (m: MediaInfo | null) => void): () => void {
    _winrtMediaListeners.add(onMedia)
    ensureWinRTWatcher()
    return () => {
      _winrtMediaListeners.delete(onMedia)
      maybeStopWinRTWatcher()
    }
  },

  // ── Media control: try WinRT SMTC first, fall back to extended media key ───
  async controlMedia(action: 'play' | 'pause' | 'next' | 'prev'): Promise<void> {
    const vk = action === 'next' ? 0xB0 : action === 'prev' ? 0xB1 : 0xB3
    const method =
      action === 'play'  ? 'TryPlayAsync' :
      action === 'pause' ? 'TryPauseAsync' :
      action === 'next'  ? 'TrySkipNextAsync' : 'TrySkipPreviousAsync'

    const script = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime 2>$null
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[Guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), ComImport]
public class MMDevEnumCom {}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDevEnum { int N1(); [PreserveSig] int GetDefaultAudioEndpoint(int df, int r, out IMMDev d); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDev { [PreserveSig] int Activate(ref Guid iid, int cls, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IASessMgr2 { int N1(); int N2(); [PreserveSig] int GetSessionEnumerator(out IASessEnum e); }
[Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IASessEnum { [PreserveSig] int GetCount(out int c); [PreserveSig] int GetSession(int i, out IASessCtrl s); }
[Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IASessCtrl { [PreserveSig] int GetState(out int st); }
[Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IASessCtrl2 {
    [PreserveSig] int GetState(out int st);
    int N1(); int N2(); int N3(); int N4(); int N5(); int N6(); int N7(); int N8();
    [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s);
    [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s);
    [PreserveSig] int GetProcessId(out uint pid);
}
[Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAMeter { [PreserveSig] int GetPeakValue(out float pk); }
public class AudioCheck {
    public static bool IsPlaying(string[] names) {
        try {
            var e = (IMMDevEnum)(new MMDevEnumCom());
            IMMDev dev; if (e.GetDefaultAudioEndpoint(0, 1, out dev) != 0 || dev == null) return false;
            Guid iid = typeof(IASessMgr2).GUID; object mo;
            if (dev.Activate(ref iid, 23, IntPtr.Zero, out mo) != 0 || mo == null) return false;
            IASessEnum se; if (((IASessMgr2)mo).GetSessionEnumerator(out se) != 0 || se == null) return false;
            int cnt; se.GetCount(out cnt);
            for (int i = 0; i < cnt; i++) {
                IASessCtrl c; if (se.GetSession(i, out c) != 0 || c == null) continue;
                int st = 0; c.GetState(out st); if (st != 1) continue;
                var c2 = c as IASessCtrl2; if (c2 == null) continue;
                uint pid = 0; c2.GetProcessId(out pid); if (pid == 0) continue;
                try {
                    string pn = System.Diagnostics.Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant();
                    bool hit = false; foreach (var n in names) { if (pn.Contains(n)) { hit = true; break; } }
                    if (!hit) continue;
                    var m = c as IAMeter;
                    if (m != null) { float pk = 0; m.GetPeakValue(out pk); if (pk > 0.0001f) return true; }
                    else return true;
                } catch {}
            }
        } catch {}
        return false;
    }
}
'@ -IgnoreWarnings 2>$null
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime] | Out-Null
$asTaskM = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and
    $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq ('IAsyncOperation' + [char]96 + '1')
})[0]
function WinRTAwait($op, $T) {
    $t = $asTaskM.MakeGenericMethod($T).Invoke($null, @($op))
    $t.Wait(3000) | Out-Null; return $t.Result
}
$handled = $false
try {
    $mgr = WinRTAwait ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
    $all = if ($mgr) { @($mgr.GetSessions()) } else { @() }
    if ('${action}' -eq 'pause') {
        $anyPlaying = $false
        foreach ($sess in $all) {
            if (-not $sess) { continue }
            $pb = $sess.GetPlaybackInfo()
            if ($pb.PlaybackStatus -eq [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackStatus]::Playing) {
                $anyPlaying = $true
                WinRTAwait ($sess.TryPauseAsync()) ([bool]) | Out-Null
                $handled = $true
            }
        }
        # Already paused in SMTC: never fall back to toggle key 0xB3 (which would start playing!)
        if (-not $anyPlaying -and $all.Count -gt 0) { $handled = $true }
        if (-not $handled -and -not [AudioCheck]::IsPlaying(@('feishin','mpv','spotify','music','vlc','chrome','msedge','firefox'))) {
            $handled = $true
        }
    } else {
        $s = if ($mgr) { $mgr.GetCurrentSession() } else { $null }
        if (-not $s -and $all.Count -gt 0) { $s = $all[0] }
        if ($s) {
            if ('${action}' -eq 'play') {
                $ok = WinRTAwait ($s.TryPlayAsync()) ([bool])
                if ($ok) { $handled = $true }
            } else {
                $ok = WinRTAwait ($s.${method}()) ([bool])
                if ($ok) { $handled = $true }
            }
        }
    }
} catch {}
if (-not $handled) {
    Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public class MediaKeyExt { [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo); }
'@ -IgnoreWarnings 2>$null
    [MediaKeyExt]::keybd_event(${vk}, 0, 1, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 35
    [MediaKeyExt]::keybd_event(${vk}, 0, 3, [UIntPtr]::Zero)
}
`
    await runPS(script, 5000)
  },
  async seekMedia(positionSec: number): Promise<boolean> {
    const ticks = Math.max(0, Math.round(positionSec * 10_000_000))
    const script = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime 2>$null
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime] | Out-Null
$asTaskM = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and
    $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq ('IAsyncOperation' + [char]96 + '1')
})[0]
function WinRTAwait($op, $T) {
    $t = $asTaskM.MakeGenericMethod($T).Invoke($null, @($op))
    $t.Wait(3000) | Out-Null; return $t.Result
}
try {
    $mgr = WinRTAwait ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
    $all = if ($mgr) { @($mgr.GetSessions()) } else { @() }
    $target = $null
    foreach ($s in $all) {
        try {
            $pb = $s.GetPlaybackInfo()
            if ($pb.PlaybackStatus -eq [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackStatus]::Playing) {
                $target = $s; break
            }
        } catch {}
    }
    if (-not $target -and $mgr) { $target = $mgr.GetCurrentSession() }
    if ($target) {
        $ok = WinRTAwait ($target.TryChangePlaybackPositionAsync([long]${ticks})) ([bool])
        if ($ok) { Write-Output '1' } else { Write-Output '0' }
    } else {
        Write-Output '0'
    }
} catch { Write-Output '0' }
`
    const out = await runPS(script, 5000)
    return out.trim() === '1'
  },
  mediaPlay(): void  { void this.controlMedia('play') },
  mediaPause(): void { void this.controlMedia('pause') },
  mediaNext(): void  { void this.controlMedia('next') },
  mediaPrev(): void  { void this.controlMedia('prev') },

  // ── Volume via persistent control worker (zero spawns) ──────────────────
  async getVolume(): Promise<number> {
    const out = await queryControlCmd('VOL', 4000)
    const n = parseInt(out, 10)
    return isNaN(n) ? 50 : Math.min(100, Math.max(0, n))
  },

  setVolume(level: number): void {
    const pct = Math.min(100, Math.max(0, Math.round(level)))
    sendControlCmd(`VOL:${pct}`)
  },

  // ── Brightness via persistent control worker (zero spawns) ────────────────
  async getBrightness(): Promise<number> {
    const out = await queryControlCmd('BRI', 4000)
    const n = parseInt(out, 10)
    return isNaN(n) ? 80 : Math.min(100, Math.max(0, n))
  },

  setBrightness(level: number): void {
    const pct = Math.min(100, Math.max(0, Math.round(level)))
    sendControlCmd(`BRI:${pct}`)
  },

  // ── Power mode via powercfg ───────────────────────────────────────────────
  getPowerMode(): Promise<string> {
    return new Promise((resolve) => {
      execFile('powercfg', ['/getactivescheme'], { timeout: 3000, windowsHide: true }, (err, stdout) => {
        if (err || !stdout) { resolve('balanced'); return }
        const m = stdout.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)
        switch (m?.[1]?.toLowerCase()) {
          case '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c': resolve('performance'); break
          case 'a1841308-3541-4fab-bc81-f71556f20b4a': resolve('saver'); break
          case 'e9a42b02-d5df-448d-aa00-03f14749eb61': resolve('best'); break
          default: resolve('balanced')
        }
      })
    })
  },

  setPowerMode(mode: string): void {
    const guid: Record<string, string> = {
      best: 'e9a42b02-d5df-448d-aa00-03f14749eb61',
      performance: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c',
      balanced: '381b4222-f694-41f0-9685-ff5bb260df2e',
      saver: 'a1841308-3541-4fab-bc81-f71556f20b4a',
    }
    const g = guid[mode] ?? guid['balanced']
    const child = spawn('powercfg', ['/setactive', g], { windowsHide: true, stdio: 'ignore' })
    child.on('error', () => {})
  },

  // ── Battery via persistent control worker (zero spawns) ───────────────────
  async getBattery(): Promise<BatteryInfo> {
    const out = await queryControlCmd('BAT', 4000)
    const [p, c] = out.split('|')
    return {
      percentage: Math.min(100, Math.max(0, parseInt(p ?? '100', 10) || 100)),
      isCharging: c?.trim() === 'True',
      timeRemaining: -1
    }
  },

  // ── Wi-Fi + Ethernet via persistent control worker (zero spawns) ──────────
  async getWifiStatus(): Promise<WifiInfo> {
    const out = await queryControlCmd('WIFI', 5000)
    const [ssid, conn, en, eth] = out.split('|')
    return {
      connected: conn?.trim() === 'True',
      ethernetConnected: eth?.trim() === 'True',
      ssid: ssid?.trim() ?? '',
      signalStrength: 75,
      enabled: en?.trim() !== 'False'
    }
  },
  setWifiEnabled(enabled: boolean): void {
    sendControlCmd(enabled ? 'WIFI:1' : 'WIFI:0')
  },

  // ── Bluetooth via WinRT Radio ─────────────────────────────────────────────
  async getBluetoothStatus(): Promise<BtInfo> {
    const out = await runPS(`
Add-Type -AssemblyName System.Runtime.WindowsRuntime 2>$null
[Windows.Devices.Radios.Radio, Windows.Devices.Radios, ContentType=WindowsRuntime] | Out-Null
$asTaskM = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and
    $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq ('IAsyncOperation' + [char]96 + '1')
})[0]
$enabled = $false
try {
    $op = [Windows.Devices.Radios.Radio]::GetRadiosAsync()
    $t = $asTaskM.MakeGenericMethod([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]]).Invoke($null, @($op))
    if ($t.Wait(2500)) {
        $bt = $t.Result | Where-Object { [string]$_.Kind -eq 'Bluetooth' } | Select-Object -First 1
        if ($bt) { $enabled = ([string]$bt.State -eq 'On') }
    }
} catch {}
Write-Output $enabled
`, 5000)
    return { enabled: out.trim() === 'True', devices: [] }
  },
  setBluetoothEnabled(enabled: boolean): void {
    sendControlCmd(enabled ? 'BT:1' : 'BT:0')
  },

  // ── Night Light via Windows CloudStore registry ───────────────────────────
  async getNightLight(): Promise<boolean> {
    const out = await runPS(`
try {
    $p = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\CloudStore\\Store\\DefaultAccount\\Current\\default$windows.data.bluelightreduction.bluelightreductionstate\\windows.data.bluelightreduction.bluelightreductionstate'
    if (Test-Path $p) {
        $d = [byte[]](Get-ItemProperty -Path $p -Name Data).Data
        if ($d -and $d.Length -ge 25 -and $d[23] -eq 0x10 -and $d[24] -eq 0x00) {
            Write-Output 'True'; exit
        }
    }
} catch {}
Write-Output 'False'
`, 3000)
    return out.trim() === 'True'
  },
  setNightLight(enabled: boolean): void {
    sendControlCmd(enabled ? 'NL:1' : 'NL:0')
  },

  // ── Audio devices (Core Audio endpoints + peak + PolicyConfig switch) ─────
  async getAudioDevices(): Promise<{ speakers: AudioDeviceInfo[]; mics: AudioDeviceInfo[] }> {
    const out = await runPS(`
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

[Guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), ComImport]
public class MMDevEnumL {}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDevEnumL {
    [PreserveSig] int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IMMDevCollL ppDevices);
    [PreserveSig] int GetDefaultAudioEndpoint(int df, int r, out IMMDevL d);
}
[Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDevCollL {
    [PreserveSig] int GetCount(out uint pcDevices);
    [PreserveSig] int Item(uint nDevice, out IMMDevL ppDevice);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDevL {
    [PreserveSig] int Activate(ref Guid iid, int cls, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    [PreserveSig] int OpenPropertyStore(int stgmAccess, out IPropStoreL ppProperties);
    [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
}
[Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IPropStoreL {
    [PreserveSig] int GetCount(out uint cProps);
    [PreserveSig] int GetAt(uint iProp, out PROPERTYKEY_L pkey);
    [PreserveSig] int GetValue(ref PROPERTYKEY_L key, out PROPVARIANT_L pv);
}
[StructLayout(LayoutKind.Sequential)]
public struct PROPERTYKEY_L { public Guid fmtid; public uint pid; }
[StructLayout(LayoutKind.Explicit)]
public struct PROPVARIANT_L {
    [FieldOffset(0)] public ushort vt;
    [FieldOffset(8)] public IntPtr pwszVal;
}
[Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAMeterL { [PreserveSig] int GetPeakValue(out float pk); }

public class AudioDevList {
    public static List<string[]> List(int flow) {
        var res = new List<string[]>();
        try {
            var e = (IMMDevEnumL)(new MMDevEnumL());
            IMMDevL defDev; string defId = "";
            if (e.GetDefaultAudioEndpoint(flow, 1, out defDev) == 0 && defDev != null) defDev.GetId(out defId);
            IMMDevCollL coll;
            if (e.EnumAudioEndpoints(flow, 1, out coll) != 0 || coll == null) return res;
            uint cnt = 0; coll.GetCount(out cnt);
            var pkName = new PROPERTYKEY_L { fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = 14 };
            for (uint i = 0; i < cnt; i++) {
                IMMDevL d; if (coll.Item(i, out d) != 0 || d == null) continue;
                string id = ""; d.GetId(out id);
                string name = id;
                IPropStoreL ps;
                if (d.OpenPropertyStore(0, out ps) == 0 && ps != null) {
                    PROPVARIANT_L pv;
                    if (ps.GetValue(ref pkName, out pv) == 0 && pv.vt == 31 && pv.pwszVal != IntPtr.Zero) {
                        name = Marshal.PtrToStringUni(pv.pwszVal);
                    }
                }
                float peak = 0;
                try {
                    Guid iid = typeof(IAMeterL).GUID; object mo;
                    if (d.Activate(ref iid, 23, IntPtr.Zero, out mo) == 0 && mo != null) ((IAMeterL)mo).GetPeakValue(out peak);
                } catch {}
                res.Add(new string[] { id, name, (id == defId ? "1" : "0"), peak.ToString("0.000", System.Globalization.CultureInfo.InvariantCulture) });
            }
        } catch {}
        return res;
    }
}
'@ -IgnoreWarnings 2>$null
$spk = @([AudioDevList]::List(0) | ForEach-Object { [PSCustomObject]@{ id=$_[0]; name=$_[1]; isDefault=($_[2] -eq '1'); peak=[double]$_[3] } })
$mic = @([AudioDevList]::List(1) | ForEach-Object { [PSCustomObject]@{ id=$_[0]; name=$_[1]; isDefault=($_[2] -eq '1'); peak=[double]$_[3] } })
ConvertTo-Json -InputObject @{ speakers=$spk; mics=$mic } -Compress -Depth 3
`, 5000)
    try {
      const parsed = JSON.parse(out || '{}')
      const norm = (arr: any[], sortByPlaying: boolean): AudioDeviceInfo[] => {
        const seenIds = new Set<string>()
        const seenNames = new Set<string>()
        const list: AudioDeviceInfo[] = []
        for (const d of (Array.isArray(arr) ? arr : [])) {
          const id = String(d.id ?? '').trim()
          const name = String(d.name ?? '').trim()
          const nameKey = name.toLowerCase()
          if (!id || !name || seenIds.has(id) || seenNames.has(nameKey)) continue
          seenIds.add(id)
          seenNames.add(nameKey)
          const peak = Number(d.peak ?? 0)
          list.push({ id, name, isDefault: Boolean(d.isDefault), peak, isPlaying: peak > 0.002 })
        }
        return list.sort((a, b) => {
          if (sortByPlaying) {
            if (a.isPlaying !== b.isPlaying) return a.isPlaying ? -1 : 1
            if (a.isPlaying && b.isPlaying && Math.abs(b.peak - a.peak) > 0.01) return b.peak - a.peak
          }
          if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1
          return a.name.localeCompare(b.name)
        })
      }
      return {
        speakers: norm(parsed.speakers, true),
        mics: norm(parsed.mics, false)
      }
    } catch {
      return { speakers: [], mics: [] }
    }
  },
  setDefaultAudioDevice(id: string): void {
    sendControlCmd(`ADEV:${id}`)
  },
  async getMicMuted(): Promise<boolean> {
    const out = await runPS(`
Add-Type -TypeDefinition @'
${CORE_AUDIO_VOL_CS}
'@ -IgnoreWarnings 2>$null
[CoreAudioVol]::GetMicMute()
`, 4000)
    return out.trim() === 'True'
  },
  setMicMuted(muted: boolean): void {
    sendControlCmd(muted ? 'MMUTE:1' : 'MMUTE:0')
  },
  openWindowsQuickSettings(): void {
    sendControlCmd('WINA:1')
  },
  openWindowsNotificationCenter(): void {
    sendControlCmd('WINN:1')
  },
  openWindowsTrayOverflow(x?: number, y?: number): void {
    const arg = (x != null && y != null) ? `${Math.round(x)},${Math.round(y)}` : '1'
    sendControlCmd(`WINTRAY:${arg}`)
  },

  // ── Pause playing music when Bluetooth radio or default audio device changes
  watchBluetoothTransition(onPaused: () => void): () => void {
    _winrtBtListeners.add(onPaused)
    ensureWinRTWatcher()
    return () => {
      _winrtBtListeners.delete(onPaused)
      maybeStopWinRTWatcher()
    }
  },

  // ── Real Windows Recycle Bin icon ─────────────────────────────────────────
  async getRecycleBinIcon(): Promise<string> {
    const script = `
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

public class StockIcon {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct SHSTOCKICONINFO {
        public uint cbSize;
        public IntPtr hIcon;
        public int iSysImageIndex;
        public int iIcon;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
        public string szPath;
    }
    [DllImport("shell32.dll")] public static extern int SHGetStockIconInfo(uint siid, uint uFlags, ref SHSTOCKICONINFO psii);
    [DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr hIcon);

    public static string GetBinIconBase64(uint siid) {
        var info = new SHSTOCKICONINFO();
        info.cbSize = (uint)Marshal.SizeOf(typeof(SHSTOCKICONINFO));
        int hr = SHGetStockIconInfo(siid, 0x00000100, ref info);
        if (hr != 0 || info.hIcon == IntPtr.Zero) return "";
        try {
            using (Icon ic = Icon.FromHandle(info.hIcon))
            using (Bitmap bmp = ic.ToBitmap())
            using (MemoryStream ms = new MemoryStream()) {
                bmp.Save(ms, ImageFormat.Png);
                return Convert.ToBase64String(ms.ToArray());
            }
        } finally {
            DestroyIcon(info.hIcon);
        }
    }
}
'@ -IgnoreWarnings 2>$null
$siid = 31
try {
    $sh = New-Object -ComObject Shell.Application
    if ($sh.Namespace(0x0A).Items().Count -gt 0) { $siid = 32 }
} catch {}
Write-Output ([StockIcon]::GetBinIconBase64($siid))
`
    return await runPS(script, 8_000)
  },

  // ── Installed apps for Launchpad (cached) ─────────────────────────────────
  async getInstalledApps(): Promise<InstalledApp[]> {
    if (_installedAppsCache && _installedAppsCache.length > 0) {
      return _installedAppsCache
    }
    const script = `
$ErrorActionPreference = 'SilentlyContinue'
# Map Start Menu .lnk names -> target exe paths
$lnkMap = @{}
$wsh = New-Object -ComObject WScript.Shell
$smDirs = @(
    "$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs",
    "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs"
)
foreach ($d in $smDirs) {
    if (-not (Test-Path $d)) { continue }
    Get-ChildItem -Path $d -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
        try {
            $sc = $wsh.CreateShortcut($_.FullName)
            $tp = $sc.TargetPath
            if ($tp -and $tp -like '*.exe' -and (Test-Path $tp)) {
                $base = [System.IO.Path]::GetFileNameWithoutExtension($_.Name).ToLower()
                if (-not $lnkMap.ContainsKey($base)) { $lnkMap[$base] = $tp }
            }
        } catch {}
    }
}

# Map UWP PackageFamilyName -> InstallLocation
$appxMap = @{}
Get-AppxPackage -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.PackageFamilyName -and $_.InstallLocation) {
        $appxMap[$_.PackageFamilyName] = $_.InstallLocation
    }
}

# KnownFolder GUIDs used by Get-StartApps
$kf = @{
    '{6D809377-6AF0-444B-8957-A3773F02200E}' = $env:ProgramFiles
    '{7C5A40EF-A0FB-4BFC-874A-C0F2E0B9FA8E}' = \${env:ProgramFiles(x86)}
    '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}' = "$env:SystemRoot\\System32"
    '{F38BF404-1D43-42F2-9305-67DE0B28FC23}' = $env:SystemRoot
}

$iconCode = @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

public class AppIconExtractor {
    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b")]
    interface IShellItemImageFactory {
        [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr phbm);
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct SIZE { public int cx; public int cy; }
    [StructLayout(LayoutKind.Sequential)]
    public struct BITMAP {
        public int bmType, bmWidth, bmHeight, bmWidthBytes;
        public short bmPlanes, bmBitsPixel;
        public IntPtr bmBits;
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct BITMAPINFOHEADER {
        public int biSize, biWidth, biHeight;
        public short biPlanes, biBitCount;
        public int biCompression, biSizeImage, biXPelsPerMeter, biYPelsPerMeter, biClrUsed, biClrImportant;
    }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void SHCreateItemFromParsingName(string pszPath, IntPtr pbc, ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory ppv);
    [DllImport("gdi32.dll")]
    static extern int GetObject(IntPtr hObj, int cb, out BITMAP bm);
    [DllImport("gdi32.dll")]
    static extern int GetDIBits(IntPtr hdc, IntPtr hbm, uint start, uint cLines, [Out] byte[] lpvBits, ref BITMAPINFOHEADER lpbmi, uint usage);
    [DllImport("user32.dll")]
    static extern IntPtr GetDC(IntPtr hWnd);
    [DllImport("user32.dll")]
    static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);
    [DllImport("gdi32.dll")]
    static extern bool DeleteObject(IntPtr hObject);

    static string ToCenteredPng(Bitmap src, int sz) {
        int w = src.Width, h = src.Height;
        int minX = w, minY = h, maxX = -1, maxY = -1;
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                if (src.GetPixel(x, y).A > 8) {
                    if (x < minX) minX = x;
                    if (y < minY) minY = y;
                    if (x > maxX) maxX = x;
                    if (y > maxY) maxY = y;
                }
            }
        }
        using (Bitmap dst = new Bitmap(sz, sz, PixelFormat.Format32bppArgb))
        using (Graphics g = Graphics.FromImage(dst))
        using (MemoryStream ms = new MemoryStream()) {
            g.Clear(Color.Transparent);
            g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
            if (maxX >= minX && maxY >= minY) {
                int cw = maxX - minX + 1;
                int ch = maxY - minY + 1;
                float pad = 4f;
                float avail = sz - pad * 2f;
                float scale = Math.Min(avail / cw, avail / ch);
                float dw = cw * scale;
                float dh = ch * scale;
                float dx = (sz - dw) / 2f;
                float dy = (sz - dh) / 2f;
                g.DrawImage(src, new RectangleF(dx, dy, dw, dh), new RectangleF(minX, minY, cw, ch), GraphicsUnit.Pixel);
            } else {
                g.DrawImage(src, 0, 0, sz, sz);
            }
            dst.Save(ms, ImageFormat.Png);
            return Convert.ToBase64String(ms.ToArray());
        }
    }

    public static string GetBase64(string appId, int sz) {
        try {
            Guid g = new Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b");
            IShellItemImageFactory f;
            SHCreateItemFromParsingName("shell:AppsFolder\\\\" + appId, IntPtr.Zero, ref g, out f);
            IntPtr hbm;
            int hr = f.GetImage(new SIZE { cx = sz, cy = sz }, 0, out hbm);
            if (hr != 0 || hbm == IntPtr.Zero) return "";
            try {
                BITMAP bm;
                if (GetObject(hbm, Marshal.SizeOf(typeof(BITMAP)), out bm) != 0 && bm.bmWidth > 0 && bm.bmHeight > 0 && bm.bmBitsPixel == 32) {
                    int w = bm.bmWidth, h = bm.bmHeight;
                    BITMAPINFOHEADER bi = new BITMAPINFOHEADER();
                    bi.biSize = Marshal.SizeOf(typeof(BITMAPINFOHEADER));
                    bi.biWidth = w;
                    bi.biHeight = -h; // negative = guaranteed top-down regardless of source DIB orientation
                    bi.biPlanes = 1;
                    bi.biBitCount = 32;
                    byte[] pixels = new byte[w * h * 4];
                    IntPtr hdc = GetDC(IntPtr.Zero);
                    int got = GetDIBits(hdc, hbm, 0, (uint)h, pixels, ref bi, 0);
                    ReleaseDC(IntPtr.Zero, hdc);
                    if (got > 0) {
                        using (Bitmap copy = new Bitmap(w, h, PixelFormat.Format32bppArgb)) {
                            var bd = copy.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
                            Marshal.Copy(pixels, 0, bd.Scan0, pixels.Length);
                            copy.UnlockBits(bd);
                            return ToCenteredPng(copy, sz);
                        }
                    }
                }
                using (Bitmap bmp = Image.FromHbitmap(hbm)) {
                    return ToCenteredPng(bmp, sz);
                }
            } finally {
                DeleteObject(hbm);
            }
        } catch { return ""; }
    }
}
'@
Add-Type -TypeDefinition $iconCode -ReferencedAssemblies System.Drawing -ErrorAction SilentlyContinue

$seen = @{}
$list = @()
foreach ($sa in (Get-StartApps | Sort-Object Name)) {
    $name = [string]$sa.Name
    $id   = [string]$sa.AppID
    if (-not $name -or -not $id) { continue }
    $nLow = $name.ToLower().Trim()
    if ($nLow -like '*uninstall*' -or $nLow -like '*help*' -or $id -like '*.chm' -or $id -like '*.url' -or $id -like 'http*' -or $id -like 'file:*') { continue }
    if ($seen[$nLow]) { continue }
    $seen[$nLow] = $true

    $exePath = ''
    foreach ($guid in $kf.Keys) {
        if ($id.StartsWith($guid, [System.StringComparison]::OrdinalIgnoreCase)) {
            $candidate = $kf[$guid] + $id.Substring($guid.Length)
            if (Test-Path $candidate) { $exePath = $candidate }
            break
        }
    }
    if (-not $exePath -and $id -like '*.exe' -and (Test-Path $id)) { $exePath = $id }
    if (-not $exePath -and $lnkMap.ContainsKey($nLow)) { $exePath = $lnkMap[$nLow] }
    if (-not $exePath -and $id -notlike '*!*' -and $id -notlike 'Chrome*' -and $id -notlike 'Microsoft.Windows.*' -and $id -notlike 'com.*' -and $id -notlike 'org.*' -and $id -notlike 'io.*') {
        if (Test-Path $id -PathType Container) { continue }
    }

    $iconB64 = ''
    if (([System.Management.Automation.PSTypeName]'AppIconExtractor').Type) {
        $iconB64 = [AppIconExtractor]::GetBase64($id, 64)
    }
    if (-not $iconB64 -and -not $exePath -and $id -like '*!*') {
        $fam = $id.Split('!')[0]
        if ($appxMap.ContainsKey($fam)) {
            $loc = $appxMap[$fam]
            $logo = Get-ChildItem -Path $loc -Recurse -Filter '*Square44x44Logo*.png' -ErrorAction SilentlyContinue | Where-Object { $_.Name -notlike '*contrast*' } | Select-Object -First 1
            if (-not $logo) { $logo = Get-ChildItem -Path $loc -Recurse -Filter '*AppList*.png' -ErrorAction SilentlyContinue | Select-Object -First 1 }
            if (-not $logo) { $logo = Get-ChildItem -Path $loc -Recurse -Filter '*Logo*.png' -ErrorAction SilentlyContinue | Select-Object -First 1 }
            if ($logo) {
                try { $iconB64 = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($logo.FullName)) } catch {}
            }
        }
    }

    $list += [PSCustomObject]@{
        name  = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($name))
        appId = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($id))
        exe   = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($exePath))
        icon  = $iconB64
    }
}
if ($list.Count -eq 0) { Write-Output '[]'; exit }
ConvertTo-Json -InputObject @($list) -Compress -Depth 2
`
    const out = await runPS(script, 20_000)
    const trimmed = (out ?? '').trim()
    if (!trimmed || trimmed === '[]') return []
    let raw: any[]
    try { const p = JSON.parse(trimmed); raw = Array.isArray(p) ? p : [p] }
    catch { return [] }

    const apps = await Promise.all(raw.map(async (a): Promise<InstalledApp> => {
      const name  = a.name  ? Buffer.from(String(a.name),  'base64').toString('utf8') : ''
      const appId = a.appId ? Buffer.from(String(a.appId), 'base64').toString('utf8') : ''
      const exePath = a.exe ? Buffer.from(String(a.exe),   'base64').toString('utf8') : ''
      const exeBase = exePath
        ? (exePath.split(/[\\/]/).pop() ?? '').replace(/\.exe$/i, '').toLowerCase()
        : name.toLowerCase().replace(/[^a-z0-9]/g, '')
      const icon  = a.icon  ? String(a.icon) : (exePath ? await getElectronIcon(exePath) : '')
      return { name, appId, exe: exeBase, icon }
    }))

    const BAD_NAME_RX = /(uninstall|uninstaller|\bhelp\b|manual|documentation|release\s*notes|what\s*is\s*new|installation\s*notes|license|\breadme\b|\bfaq\b|website|\bvisit\b|\babout\b|check\s*for\s*updates|reset\s*preferences|reset\s*utility|\bskinned\b|install\s*additional\s*tools|module\s*docs|command\s*prompt\s*for|\(x86\)|powershell\s*ise|component\s*services|defragment|disk\s*cleanup|event\s*viewer|iscsi\s*initiator|steps\s*recorder|system\s*configuration|system\s*information|performance\s*monitor|voice\s*access|windows\s*memory\s*diagnostic|windows\s*tools|character\s*map|firewall\s*with\s*advanced|stack\s*builder|virtual\s*network\s*editor|configure\s*java|feedback\s*hub|get\s*started|click\s*to\s*do|microsoft\s*family|visual\s*studio\s*installer|wsl\s*settings|^\s*documents\s*$|git\s*(bash|cmd|gui)|^msys2\b|mingw\s*installation|odbc\s*data\s*sources|office\s*language|postman\s*agent|^postgis\b|^postgresql\b|^pgpointcloud\b|^pgrouting\b|^pgsphere\b|pgadmin\s*doc|reload\s*configuration|node\.js\s*command\s*prompt|python\s*3\.\d+\s*\(64-bit\)|^idle\s*\(python|sql\s*shell|narrator|magnifier|on-screen\s*keyboard|live\s*captions|quick\s*assist|recovery\s*drive|resource\s*monitor|registry\s*editor|wireless\s*display|windows\s*backup|microsoft\s*azure)/i
    const BAD_ID_RX = /(\.chm|\.url|\.html?|\.pdf|\.txt|\.rtf|\.msc|\.bat|\.cmd)$|^(https?|file):/i
    const isWantedApp = (a: InstalledApp) => {
      if (!a.name || !a.appId || !a.icon) return false
      const n = a.name.toLowerCase().trim()
      if (BAD_NAME_RX.test(n) || BAD_ID_RX.test(a.appId)) return false
      if (n.includes('mysql') && !n.includes('workbench')) return false
      if ((/^pg/i.test(n) || n.includes('postgres') || n.includes('postgis')) && !n.includes('pgadmin 4')) return false
      if (n.includes('vlc') && n !== 'vlc media player') return false
      if (n.includes('powershell') && n !== 'windows powershell') return false
      return true
    }

    _installedAppsCache = apps.filter(isWantedApp)
    return _installedAppsCache
  },

  launchInstalledApp(appId: string): void {
    const child = spawn('explorer.exe', [`shell:AppsFolder\\${appId}`], {
      detached: true,
      stdio: 'ignore'
    })
    child.unref()
  },

  /**
   * Watches the active foreground window via a single persistent PowerShell process.
   * Calls onChange(true) when on Desktop (or VizionDeck itself), onChange(false) when inside an app.
   */
  watchForegroundDesktop(onChange: (onDesktop: boolean) => void): () => void {
    _win32FgListeners.add(onChange)
    ensureWin32Watcher()
    if (_lastFgDesktop !== null) {
      try { onChange(_lastFgDesktop) } catch { }
    }
    return () => {
      _win32FgListeners.delete(onChange)
      maybeStopWin32Watcher()
    }
  },

  watchForegroundHwnd(onChange: (hwnd: number) => void): () => void {
    _win32FgHwndListeners.add(onChange)
    ensureWin32Watcher()
    return () => {
      _win32FgHwndListeners.delete(onChange)
      maybeStopWin32Watcher()
    }
  },

  /** Enable or disable Windows native toast notification popups */
  setWindowsToastsEnabled(enabled: boolean): void {
    const val = enabled ? 1 : 0
    void runPS(`Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\PushNotifications' -Name 'ToastEnabled' -Value ${val} -Type DWord -Force -ErrorAction SilentlyContinue`, 4000)
  },

  /** Copy a file to Windows clipboard (CF_HDROP) so Ctrl+V pastes the file */
  copyFileToClipboard(filePath: string): void {
    const escaped = filePath.replace(/'/g, "''")
    const child = spawn(
      'powershell.exe',
      [
        '-STA', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
        `Add-Type -AssemblyName System.Windows.Forms; $c = New-Object System.Collections.Specialized.StringCollection; [void]$c.Add('${escaped}'); [System.Windows.Forms.Clipboard]::SetFileDropList($c)`
      ],
      { stdio: 'ignore', windowsHide: true }
    )
    child.on('error', () => {})
  },

  /** Get current Windows desktop wallpaper resized as a data URL for ambient animation */
  async getDesktopWallpaper(): Promise<string> {
    try {
      const transcoded = join(process.env['APPDATA'] || '', 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper')
      let wpPath = existsSync(transcoded) ? transcoded : ''
      if (!wpPath) {
        wpPath = (await runPS(`(Get-ItemProperty 'HKCU:\\Control Panel\\Desktop' -Name WallPaper -ErrorAction SilentlyContinue).WallPaper`, 4000)).trim()
      }
      if (!wpPath || !existsSync(wpPath)) return ''
      let img = nativeImage.createFromPath(wpPath)
      if (img.isEmpty()) {
        img = nativeImage.createFromBuffer(readFileSync(wpPath))
      }
      if (img.isEmpty()) return ''
      return img.resize({ width: 720 }).toDataURL()
    } catch { return '' }
  },

  /**
   * Watches Windows Toast notifications via WinRT UserNotificationListener
   * and emits new notifications as they arrive.
   */
  watchNotifications(onNotif: (n: { id: number; app: string; title: string; body: string }) => void): () => void {
    _winrtNotifListeners.add(onNotif)
    ensureWinRTWatcher()
    return () => {
      _winrtNotifListeners.delete(onNotif)
      maybeStopWinRTWatcher()
    }
  },

  /**
   * Embeds a live wallpaper HWND behind desktop icons (Win 11 24H2 Raised Desktop
   * or classic WorkerW sibling) via viziondeck-helper.exe.
   */
  async embedWallpaperWindow(hwnd: number): Promise<string> {
    ensureWin32Watcher()
    if (!_win32UsingHelper || !_win32Child?.stdin?.writable) return 'err:no_helper'
    const id = String(++_ctrlQueryId)
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        _ctrlPending.delete(id)
        resolve('err:timeout')
      }, 4000)
      _ctrlPending.set(id, { resolve, timer })
      try {
        _win32Child!.stdin!.write(`Q:${id}:WP_EMBED:${Math.trunc(hwnd)}\n`)
      } catch {
        clearTimeout(timer)
        _ctrlPending.delete(id)
        resolve('err:write_failed')
      }
    })
  },

  /**
   * Applies a static image wallpaper directly via Win32 SystemParametersInfoW (0% RAM/GPU).
   */
  async setStaticWallpaper(filePath: string): Promise<boolean> {
    ensureWin32Watcher()
    if (_win32UsingHelper && _win32Child?.stdin?.writable) {
      const id = String(++_ctrlQueryId)
      const res = await new Promise<string>((resolve) => {
        const timer = setTimeout(() => {
          _ctrlPending.delete(id)
          resolve('err:timeout')
        }, 1500)
        _ctrlPending.set(id, { resolve, timer })
        try {
          _win32Child!.stdin!.write(`Q:${id}:WP_SET:${filePath}\n`)
        } catch {
          clearTimeout(timer)
          _ctrlPending.delete(id)
          resolve('err:write_failed')
        }
      })
      if (res === 'ok') return true
    }
    // Fallback if helper binary hasn't been rebuilt with WP_SET yet
    try {
      const escaped = filePath.replace(/'/g, "''")
      const out = await runPS(`
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class WPSet {
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    public static extern bool SystemParametersInfo(int uAction, int uParam, string lpvParam, int fuWinIni);
}
'@ -IgnoreWarnings 2>$null
$ok = [WPSet]::SystemParametersInfo(20, 0, '${escaped}', 3)
if ($ok) { 'ok' } else { 'err' }
`, 8000)
      return out.trim() === 'ok'
    } catch {
      return false
    }
  },

  /**
   * Enables or disables zero-overhead auto-pause monitoring in viziondeck-helper.exe.
   */
  setWallpaperWatch(enabled: boolean, pauseFs: boolean, pauseMax: boolean, pauseBat: boolean): void {
    if (!_win32UsingHelper || !_win32Child?.stdin?.writable) return
    try {
      const msg = `WP_WATCH:${enabled ? 1 : 0}:${pauseFs ? 1 : 0}:${pauseMax ? 1 : 0}:${pauseBat ? 1 : 0}\n`
      _win32Child.stdin.write(msg)
    } catch { /* ignore */ }
  },

  watchWallpaperPause(onChange: (paused: boolean, reason: string) => void): () => void {
    _wpPauseListeners.add(onChange)
    return () => {
      _wpPauseListeners.delete(onChange)
    }
  },

  playNativeLiveWallpaper(filePath: string, muted: boolean, speed: number): boolean {
    ensureWin32Watcher()
    if (!_win32UsingHelper || !_win32Child?.stdin?.writable) return false
    try {
      _win32Child.stdin.write(`WP_PLAY:${muted ? 1 : 0}:${speed}:${filePath}\n`)
      return true
    } catch {
      return false
    }
  },

  stopNativeLiveWallpaper(): void {
    if (!_win32UsingHelper || !_win32Child?.stdin?.writable) return
    try {
      _win32Child.stdin.write('WP_STOP\n')
    } catch { /* ignore */ }
  },

  setNativeLiveWallpaperMuted(muted: boolean): void {
    if (!_win32UsingHelper || !_win32Child?.stdin?.writable) return
    try {
      _win32Child.stdin.write(`WP_MUTE:${muted ? 1 : 0}\n`)
    } catch { /* ignore */ }
  },

  setNativeLiveWallpaperSpeed(speed: number): void {
    if (!_win32UsingHelper || !_win32Child?.stdin?.writable) return
    try {
      _win32Child.stdin.write(`WP_SPEED:${speed}\n`)
    } catch { /* ignore */ }
  },

  async startRecording(opts: {
    outDir: string
    source: string
    fps: number
    quality: string
    micEnabled: boolean
    sysAudioEnabled: boolean
  }): Promise<{ ok: boolean; videoPath?: string; eventsPath?: string; error?: string }> {
    ensureWin32Watcher()
    if (!_win32UsingHelper || !_win32Child?.stdin?.writable) {
      return { ok: false, error: 'viziondeck-helper not running' }
    }
    const id = String(++_ctrlQueryId)
    const raw = await new Promise<string>((resolve) => {
      const timer = setTimeout(() => {
        _ctrlPending.delete(id)
        resolve('err:timeout')
      }, 6000)
      _ctrlPending.set(id, { resolve, timer })
      try {
        _win32Child!.stdin!.write(`Q:${id}:REC_START:${JSON.stringify(opts)}\n`)
      } catch {
        clearTimeout(timer)
        _ctrlPending.delete(id)
        resolve('err:write_failed')
      }
    })
    if (raw.startsWith('err:')) return { ok: false, error: raw.slice(4) }
    try {
      return JSON.parse(raw)
    } catch {
      return { ok: false, error: raw }
    }
  },

  async pauseRecording(): Promise<{ ok: boolean; paused?: boolean }> {
    if (!_win32UsingHelper || !_win32Child?.stdin?.writable) return { ok: false }
    const id = String(++_ctrlQueryId)
    const raw = await new Promise<string>((resolve) => {
      const timer = setTimeout(() => {
        _ctrlPending.delete(id)
        resolve('err:timeout')
      }, 3000)
      _ctrlPending.set(id, { resolve, timer })
      try {
        _win32Child!.stdin!.write(`Q:${id}:REC_PAUSE\n`)
      } catch {
        clearTimeout(timer)
        _ctrlPending.delete(id)
        resolve('err:write_failed')
      }
    })
    if (raw === 'ok:1') return { ok: true, paused: true }
    if (raw === 'ok:0') return { ok: true, paused: false }
    return { ok: false }
  },

  async stopRecording(): Promise<{
    ok: boolean
    videoPath?: string
    eventsPath?: string
    durationMs?: number
    width?: number
    height?: number
    fps?: number
    error?: string
  }> {
    if (!_win32UsingHelper || !_win32Child?.stdin?.writable) {
      return { ok: false, error: 'viziondeck-helper not running' }
    }
    const id = String(++_ctrlQueryId)
    const raw = await new Promise<string>((resolve) => {
      const timer = setTimeout(() => {
        _ctrlPending.delete(id)
        resolve('err:timeout')
      }, 120_000)
      _ctrlPending.set(id, { resolve, timer })
      try {
        _win32Child!.stdin!.write(`Q:${id}:REC_STOP\n`)
      } catch {
        clearTimeout(timer)
        _ctrlPending.delete(id)
        resolve('err:write_failed')
      }
    })
    if (raw.startsWith('err:')) return { ok: false, error: raw.slice(4) }
    try {
      const parsed = JSON.parse(raw)
      return { ok: true, ...parsed }
    } catch {
      return { ok: false, error: raw }
    }
  },

  onExportProgress(cb: (pct: number) => void): () => void {
    _recExportListeners.add(cb)
    return () => { _recExportListeners.delete(cb) }
  },

  async exportRecordingMp4(opts: {
    videoPath: string
    eventsPath?: string
    outPath: string
    project: any
  }): Promise<{ ok: boolean; outPath?: string; error?: string }> {
    ensureWin32Watcher()
    if (!_win32UsingHelper || !_win32Child?.stdin?.writable) {
      return { ok: false, error: 'viziondeck-helper not running' }
    }
    const id = String(++_ctrlQueryId)
    const raw = await new Promise<string>((resolve) => {
      const timer = setTimeout(() => {
        _ctrlPending.delete(id)
        resolve('err:timeout')
      }, 600_000)
      _ctrlPending.set(id, { resolve, timer })
      try {
        _win32Child!.stdin!.write(`Q:${id}:REC_EXPORT:${JSON.stringify(opts)}\n`)
      } catch {
        clearTimeout(timer)
        _ctrlPending.delete(id)
        resolve('err:write_failed')
      }
    })
    if (raw.startsWith('err:')) return { ok: false, error: raw.slice(4) }
    try {
      return JSON.parse(raw)
    } catch {
      return { ok: false, error: raw }
    }
  },
}

// ── Send a virtual media key (fire-and-forget) ────────────────────────────────
function _sendKey(vk: number): void {
  const script = `
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public class MediaKey { [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo); }
'@ -IgnoreWarnings 2>$null
[MediaKey]::keybd_event(${vk},0,0,[UIntPtr]::Zero)
Start-Sleep -Milliseconds 50
[MediaKey]::keybd_event(${vk},0,2,[UIntPtr]::Zero)
`
  const tmp = join(tmpdir(), `viziondeck_key_${Date.now()}.ps1`)
  writeFileSync(tmp, `\uFEFF${script}`, 'utf8')
  const child = spawn('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmp],
    { windowsHide: true, detached: true }
  )
  child.on('close', () => { try { unlinkSync(tmp) } catch { } })
}
