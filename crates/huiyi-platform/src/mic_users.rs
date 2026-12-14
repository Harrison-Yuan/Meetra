//! 谁在用麦克风：CoreAudio 的尽力探测。
//!
//! macOS 没有公开 API 直接回答「这台输入设备正被哪些进程采集」。这里组合两个公开信号：
//!
//! 1. 默认输入设备的 `kAudioDevicePropertyDeviceIsRunningSomewhere` —— 当前有没有进程在采集；
//! 2. 进程对象列表的 `kAudioProcessPropertyIsRunningInput`（macOS 14.2+）—— 谁真的在采集输入。
//!
//! 旧系统没有进程对象列表时，退回 `kAudioHardwarePropertyTranslatePIDToProcessObject`：
//! 只能判断「是不是 CoreAudio 客户端」，比前者宽泛。
//!
//! 再和正在运行的会议应用取交集，得到「大概率正在用麦克风」的列表。结果只用于界面提示与
//! 自动结束判定，不触发任何自动行为，所以查询失败时统一标记 `unknown`，让界面明说判断不了。

use serde::Serialize;

/// 占用麦克风的进程。
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MicUser {
    pub name: String,
    pub bundle_id: String,
    pub pid: i32,
}

/// 麦克风占用概况。
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MicUsage {
    /// 有没有进程正在采集默认输入设备。
    pub capturing: bool,
    /// 疑似正在用麦克风的会议应用。
    pub users: Vec<MicUser>,
    /// CoreAudio 查询失败，无法判断。
    pub unknown: bool,
}

#[cfg(target_os = "macos")]
mod imp {
    use super::MicUser;
    use crate::apps::running_meeting_apps;
    use std::os::raw::c_void;

    const fn fourcc(bytes: &[u8; 4]) -> u32 {
        ((bytes[0] as u32) << 24)
            | ((bytes[1] as u32) << 16)
            | ((bytes[2] as u32) << 8)
            | bytes[3] as u32
    }

    const AUDIO_OBJECT_SYSTEM: u32 = 1;
    const SCOPE_GLOBAL: u32 = fourcc(b"glob");
    const SCOPE_INPUT: u32 = fourcc(b"inpt");
    const ELEMENT_MAIN: u32 = fourcc(b"main");

    const PROPERTY_DEFAULT_INPUT_DEVICE: u32 = fourcc(b"dIn ");
    const PROPERTY_DEVICE_IS_RUNNING_SOMEWHERE: u32 = fourcc(b"gone");
    const PROPERTY_TRANSLATE_PID_TO_PROCESS_OBJECT: u32 = fourcc(b"id2p");
    const PROPERTY_PROCESS_OBJECT_LIST: u32 = fourcc(b"prs#");
    const PROPERTY_PROCESS_PID: u32 = fourcc(b"ppid");
    const PROPERTY_PROCESS_IS_RUNNING_INPUT: u32 = fourcc(b"piri");

    const NO_ERROR: i32 = 0;
    const AUDIO_OBJECT_UNKNOWN: u32 = 0;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct AudioObjectPropertyAddress {
        selector: u32,
        scope: u32,
        element: u32,
    }

    #[link(name = "CoreAudio", kind = "framework")]
    extern "C" {
        fn AudioObjectGetPropertyData(
            object_id: u32,
            address: *const AudioObjectPropertyAddress,
            qualifier_data_size: u32,
            qualifier_data: *const c_void,
            data_size: *mut u32,
            data: *mut c_void,
        ) -> i32;
    }

    /// 读一个不定长的 AudioObject 属性。
    unsafe fn property_bytes(
        object_id: u32,
        address: &AudioObjectPropertyAddress,
        qualifier: Option<&i32>,
        buffer: &mut [u8],
    ) -> Option<usize> {
        let (qualifier_size, qualifier_ptr) = match qualifier {
            Some(value) => (
                std::mem::size_of::<i32>() as u32,
                value as *const i32 as *const c_void,
            ),
            None => (0usize as u32, std::ptr::null()),
        };
        let mut size = buffer.len() as u32;
        let status = AudioObjectGetPropertyData(
            object_id,
            address,
            qualifier_size,
            qualifier_ptr,
            &mut size,
            buffer.as_mut_ptr() as *mut c_void,
        );
        if status != NO_ERROR || size as usize > buffer.len() {
            return None;
        }
        Some(size as usize)
    }

    /// 默认输入设备；没有可用设备时返回 None。
    pub fn default_input_device() -> Option<u32> {
        let address = AudioObjectPropertyAddress {
            selector: PROPERTY_DEFAULT_INPUT_DEVICE,
            scope: SCOPE_GLOBAL,
            element: ELEMENT_MAIN,
        };
        let mut buffer = [0u8; 4];
        unsafe { property_bytes(AUDIO_OBJECT_SYSTEM, &address, None, &mut buffer) }?;
        let device = u32::from_le_bytes(buffer);
        (device != AUDIO_OBJECT_UNKNOWN).then_some(device)
    }

    /// 设备是不是正在被某个进程采集（scope 传 Input 即「有没有人在收」）。
    pub fn device_is_capturing(device: u32) -> Option<bool> {
        let address = AudioObjectPropertyAddress {
            selector: PROPERTY_DEVICE_IS_RUNNING_SOMEWHERE,
            scope: SCOPE_INPUT,
            element: ELEMENT_MAIN,
        };
        let mut buffer = [0u8; 4];
        let size = unsafe { property_bytes(device, &address, None, &mut buffer) }?;
        if size < 4 {
            return None;
        }
        Some(u32::from_le_bytes(buffer) != 0)
    }

    /// 该进程是不是 CoreAudio 客户端（连接过音频子系统）。
    pub fn is_audio_client(pid: i32) -> bool {
        let address = AudioObjectPropertyAddress {
            selector: PROPERTY_TRANSLATE_PID_TO_PROCESS_OBJECT,
            scope: SCOPE_GLOBAL,
            element: ELEMENT_MAIN,
        };
        let mut buffer = [0u8; 4];
        match unsafe { property_bytes(AUDIO_OBJECT_SYSTEM, &address, Some(&pid), &mut buffer) } {
            Some(_) => u32::from_le_bytes(buffer) != AUDIO_OBJECT_UNKNOWN,
            None => false,
        }
    }

    /// 正在采集输入的进程 pid（macOS 14.2+ 的进程对象列表）。
    /// 系统太旧读不到时返回 None，由调用方退回宽泛的判断。
    pub fn input_pids() -> Option<std::collections::HashSet<i32>> {
        let address = AudioObjectPropertyAddress {
            selector: PROPERTY_PROCESS_OBJECT_LIST,
            scope: SCOPE_GLOBAL,
            element: ELEMENT_MAIN,
        };
        // 列表是 AudioObjectID 数组；64 个客户端已经远超过一台机器的常见规模。
        let mut buffer = [0u8; 4 * 64];
        let size = unsafe { property_bytes(AUDIO_OBJECT_SYSTEM, &address, None, &mut buffer) }?;
        let mut pids = std::collections::HashSet::new();
        for chunk in buffer[..size].chunks_exact(4) {
            let object = u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
            if object == AUDIO_OBJECT_UNKNOWN {
                continue;
            }
            let pid_address = AudioObjectPropertyAddress {
                selector: PROPERTY_PROCESS_PID,
                scope: SCOPE_GLOBAL,
                element: ELEMENT_MAIN,
            };
            let mut pid_bytes = [0u8; 4];
            let Some(pid_size) =
                (unsafe { property_bytes(object, &pid_address, None, &mut pid_bytes) })
            else {
                continue;
            };
            if pid_size < 4 {
                continue;
            }
            let running_address = AudioObjectPropertyAddress {
                selector: PROPERTY_PROCESS_IS_RUNNING_INPUT,
                scope: SCOPE_GLOBAL,
                element: ELEMENT_MAIN,
            };
            let mut running = [0u8; 4];
            let Some(running_size) =
                (unsafe { property_bytes(object, &running_address, None, &mut running) })
            else {
                continue;
            };
            if running_size < 4 || u32::from_le_bytes(running) == 0 {
                continue;
            }
            pids.insert(i32::from_le_bytes(pid_bytes));
        }
        Some(pids)
    }

    /// 疑似正在用麦克风的会议应用。
    pub fn users() -> Vec<MicUser> {
        let apps = running_meeting_apps();
        match input_pids() {
            // 进程对象列表能给出「正在采集输入」，只认它。
            Some(pids) => apps
                .into_iter()
                .filter(|app| app.pid > 0 && pids.contains(&app.pid))
                .map(|app| MicUser {
                    name: app.name,
                    bundle_id: app.bundle_id,
                    pid: app.pid,
                })
                .collect(),
            // 旧系统只能判断「是不是 CoreAudio 客户端」，比实际采集宽泛。
            None => apps
                .into_iter()
                .filter(|app| app.pid > 0 && is_audio_client(app.pid))
                .map(|app| MicUser {
                    name: app.name,
                    bundle_id: app.bundle_id,
                    pid: app.pid,
                })
                .collect(),
        }
    }
}

#[cfg(target_os = "macos")]
pub fn mic_usage() -> MicUsage {
    // 没授权时读默认输入也会把系统授权框弹出来：让首次启动引导先问，
    // 这里如实报「不知道」，而不是替用户触发一次授权。
    if crate::permissions::microphone_status() != "authorized" {
        return MicUsage {
            capturing: false,
            users: Vec::new(),
            unknown: true,
        };
    }
    let Some(device) = imp::default_input_device() else {
        return MicUsage {
            capturing: false,
            users: Vec::new(),
            unknown: true,
        };
    };
    let Some(capturing) = imp::device_is_capturing(device) else {
        return MicUsage {
            capturing: false,
            users: Vec::new(),
            unknown: true,
        };
    };
    if !capturing {
        return MicUsage {
            capturing: false,
            users: Vec::new(),
            unknown: false,
        };
    }
    MicUsage {
        capturing: true,
        users: imp::users(),
        unknown: false,
    }
}

#[cfg(not(target_os = "macos"))]
pub fn mic_usage() -> MicUsage {
    MicUsage {
        capturing: false,
        users: Vec::new(),
        unknown: true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn usage_probe_does_not_panic() {
        // 结果取决于本机设备与进程状态，这里只保证调用安全。
        let usage = mic_usage();
        if !usage.unknown {
            for user in &usage.users {
                assert!(!user.name.is_empty());
                assert!(user.pid > 0);
            }
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn input_probe_does_not_panic() {
        if let Some(pids) = imp::input_pids() {
            assert!(pids.iter().all(|pid| *pid > 0));
        }
    }
}
