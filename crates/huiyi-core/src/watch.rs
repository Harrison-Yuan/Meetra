//! 会议自动开始/结束的判定：纯逻辑，不碰平台。
//!
//! - `MeetingStartWatch`：会议软件持续占用麦克风一段时间后，提示一次「要开始记录吗」。
//!   只提示，绝不自己开始录音。
//! - `MeetingEndWatch`：两路信号决定一场没人结束的会议该收尾：会议软件松开麦克风（挂断），
//!   或很久没有新句子。会议软件还在通话时，静音不算数。
//!
//! 参考实现：`huiyi/src/HuiYi.Core/MeetingStartWatch.cs`、`MeetingEndWatch.cs`。

use std::collections::{BTreeMap, HashMap, HashSet};
use std::time::{Duration, Instant};

/// 会议软件持续占用麦克风这么久才提示，避免切个应用就弹一次。
pub const DEFAULT_DEBOUNCE: Duration = Duration::from_secs(5);

/// 空闲时盯着会议软件：一场通话只提示一次。
pub struct MeetingStartWatch {
    debounce: Duration,
    active_since: HashMap<String, Instant>,
    handled: HashSet<String>,
}

impl Default for MeetingStartWatch {
    fn default() -> Self {
        Self::new(DEFAULT_DEBOUNCE)
    }
}

impl MeetingStartWatch {
    pub fn new(debounce: Duration) -> Self {
        Self {
            debounce: debounce.max(Duration::from_secs(1)),
            active_since: HashMap::new(),
            handled: HashSet::new(),
        }
    }

    /// 评估当前正在用麦克风的会议应用；持续够久就返回一次 `(appId, name)`。
    ///
    /// `listening` 为真时把当前所有应用记作「这场已处理」，会议结束后不再补提示。
    pub fn tick(
        &mut self,
        now: Instant,
        active: &BTreeMap<String, String>,
        listening: bool,
        enabled: bool,
    ) -> Option<(String, String)> {
        // 离开麦克风的应用要从两份记录里清掉，下一场通话才能重新提示。
        self.active_since
            .retain(|id, _| active.contains_key(id));
        self.handled.retain(|id| active.contains_key(id));

        if listening {
            self.handled.extend(active.keys().cloned());
            self.active_since.clear();
            return None;
        }
        if !enabled || active.is_empty() {
            self.active_since.clear();
            return None;
        }
        for (id, name) in active {
            if self.handled.contains(id) {
                continue;
            }
            match self.active_since.get(id) {
                None => {
                    self.active_since.insert(id.clone(), now);
                }
                Some(first) if now.saturating_duration_since(*first) >= self.debounce => {
                    self.handled.insert(id.clone());
                    self.active_since.remove(id);
                    return Some((id.clone(), name.clone()));
                }
                Some(_) => {}
            }
        }
        None
    }

    /// 用户点了「不用」：这场通话不再提示，直到应用离开麦克风。
    pub fn dismiss(&mut self, app_id: &str) {
        if app_id.trim().is_empty() {
            return;
        }
        self.handled.insert(app_id.to_string());
        self.active_since.remove(app_id);
    }
}

/// 没人说话时怎么处理。
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Silence {
    /// 先提醒，倒计时结束再停止记录。
    #[default]
    Prompt,
    /// 直接结束。
    End,
    /// 不处理。
    Off,
}

impl Silence {
    /// 读设置文件里的字符串；未知值按默认的「先提醒再结束」。
    pub fn parse(value: &str) -> Self {
        match value.trim().to_ascii_lowercase().as_str() {
            "end" => Self::End,
            "off" => Self::Off,
            _ => Self::Prompt,
        }
    }
}

/// `MeetingEndWatch` 的判定参数。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EndConfig {
    /// 会议软件松开麦克风（挂断）时自动结束。
    pub follow_apps: bool,
    pub silence: Silence,
    /// 多久没有新句子算「没人说话」。
    pub silence_after: Duration,
    /// 「先提醒再结束」的倒计时。
    pub countdown: Duration,
    /// 挂断后的宽限：重连、误判都留出时间。
    pub app_grace: Duration,
}

impl Default for EndConfig {
    fn default() -> Self {
        Self {
            follow_apps: true,
            silence: Silence::Prompt,
            silence_after: Duration::from_secs(10 * 60),
            countdown: Duration::from_secs(60),
            app_grace: Duration::from_secs(30),
        }
    }
}

/// 为什么该结束。
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum EndReason {
    /// 会议软件「{0}」松开了麦克风。
    AppLeft(String),
    /// 很久没有新句子。
    Silence,
    /// 整场会议一句话都没说过。
    NobodySpoke,
}

/// 已经挂起的结束：界面据此显示倒计时，用户还能点「继续记录」。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Pending {
    pub reason: EndReason,
    pub deadline: Instant,
}

/// 一场会议的生命周期观察者。
pub struct MeetingEndWatch {
    settings: EndConfig,
    waiting: Option<Pending>,
    last_speech: Instant,
    in_call: BTreeMap<String, String>,
}

impl MeetingEndWatch {
    pub fn new(settings: EndConfig, start: Instant) -> Self {
        Self {
            settings,
            waiting: None,
            last_speech: start,
            in_call: BTreeMap::new(),
        }
    }

    /// 设置会中可能被改（静音时长、提醒方式），每次 tick 前同步一次。
    pub fn set_config(&mut self, settings: EndConfig) {
        self.settings = settings;
    }

    /// 听到新内容：刷新静音计时，并取消静音倒计时。
    pub fn heard(&mut self, now: Instant) {
        self.last_speech = now;
        if matches!(
            self.waiting.as_ref().map(|pending| &pending.reason),
            Some(EndReason::Silence)
        ) {
            self.waiting = None;
        }
    }

    /// 用户点了「继续记录」。
    pub fn keep_going(&mut self, now: Instant) {
        self.waiting = None;
        self.last_speech = now;
        self.in_call.clear();
    }

    pub fn pending(&self) -> Option<&Pending> {
        self.waiting.as_ref()
    }

    /// 评估当前状态；返回 `Some(reason)` 表示现在就该结束。
    ///
    /// `calls`：此刻正在占用麦克风的会议应用（id → 名称）。`said`：这场会议已经有句子。
    pub fn tick(
        &mut self,
        now: Instant,
        calls: &BTreeMap<String, String>,
        said: bool,
    ) -> Option<EndReason> {
        let in_a_call = self.settings.follow_apps && !calls.is_empty();
        if !said {
            self.in_call = if self.settings.follow_apps {
                calls.clone()
            } else {
                BTreeMap::new()
            };
            self.waiting = None;
            if self.settings.silence != Silence::Off
                && !in_a_call
                && now.saturating_duration_since(self.last_speech) >= self.settings.silence_after
            {
                return Some(EndReason::NobodySpoke);
            }
            return None;
        }

        if self.settings.follow_apps {
            for (id, name) in calls {
                self.in_call.insert(id.clone(), name.clone());
            }
            let hung_up = !self.in_call.is_empty()
                && self.in_call.keys().all(|id| !calls.contains_key(id));
            // 宽限期内重新连上：取消挂断判定。
            if !hung_up
                && matches!(
                    self.waiting.as_ref().map(|pending| &pending.reason),
                    Some(EndReason::AppLeft(_))
                )
            {
                self.waiting = None;
            }
            if hung_up
                && matches!(
                    self.waiting.as_ref().map(|pending| &pending.reason),
                    None | Some(EndReason::Silence)
                )
            {
                let name = self
                    .in_call
                    .values()
                    .next()
                    .cloned()
                    .unwrap_or_default();
                self.waiting = Some(Pending {
                    reason: EndReason::AppLeft(name),
                    deadline: now + self.settings.app_grace,
                });
            }
        } else if matches!(
            self.waiting.as_ref().map(|pending| &pending.reason),
            Some(EndReason::AppLeft(_))
        ) {
            self.waiting = None;
        }

        if self.waiting.is_none()
            && self.settings.silence != Silence::Off
            && !in_a_call
            && now.saturating_duration_since(self.last_speech) >= self.settings.silence_after
        {
            if self.settings.silence == Silence::End {
                return Some(EndReason::Silence);
            }
            self.waiting = Some(Pending {
                reason: EndReason::Silence,
                deadline: now + self.settings.countdown,
            });
        }
        if (self.settings.silence == Silence::Off || in_a_call)
            && matches!(
                self.waiting.as_ref().map(|pending| &pending.reason),
                Some(EndReason::Silence)
            )
        {
            self.waiting = None;
        }
        if let Some(pending) = self.waiting.clone() {
            if now >= pending.deadline {
                self.waiting = None;
                return Some(pending.reason);
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn calls(entries: &[(&str, &str)]) -> BTreeMap<String, String> {
        entries
            .iter()
            .map(|(id, name)| (id.to_string(), name.to_string()))
            .collect()
    }

    fn at(start: Instant, seconds: u64) -> Instant {
        start + Duration::from_secs(seconds)
    }

    #[test]
    fn start_prompts_after_sustained_mic_use_once_per_call() {
        let mut watch = MeetingStartWatch::new(Duration::from_secs(5));
        let start = Instant::now();
        let zoom = calls(&[("us.zoom.xos", "Zoom")]);
        assert_eq!(watch.tick(start, &zoom, false, true), None);
        assert_eq!(watch.tick(at(start, 4), &zoom, false, true), None);
        assert_eq!(
            watch.tick(at(start, 5), &zoom, false, true),
            Some(("us.zoom.xos".into(), "Zoom".into()))
        );
        // 同一场通话不再重复提示。
        assert_eq!(watch.tick(at(start, 60), &zoom, false, true), None);
    }

    #[test]
    fn start_prompts_again_on_a_later_call() {
        let mut watch = MeetingStartWatch::new(Duration::from_secs(5));
        let start = Instant::now();
        let zoom = calls(&[("us.zoom.xos", "Zoom")]);
        assert_eq!(watch.tick(at(start, 5), &zoom, false, true), None);
        assert!(watch.tick(at(start, 10), &zoom, false, true).is_some());
        // 挂断：应用离开麦克风，记录清空。
        assert_eq!(watch.tick(at(start, 10), &calls(&[]), false, true), None);
        // 下一次通话重新计时。
        assert_eq!(watch.tick(at(start, 20), &zoom, false, true), None);
        assert!(watch.tick(at(start, 25), &zoom, false, true).is_some());
    }

    #[test]
    fn start_does_not_prompt_while_listening_or_disabled() {
        let mut watch = MeetingStartWatch::new(Duration::from_secs(5));
        let start = Instant::now();
        let zoom = calls(&[("us.zoom.xos", "Zoom")]);
        assert_eq!(watch.tick(start, &zoom, true, true), None);
        assert_eq!(watch.tick(at(start, 60), &zoom, false, true), None);
        // 关掉提醒后也不提示。
        assert_eq!(watch.tick(at(start, 120), &zoom, false, false), None);
    }

    #[test]
    fn start_dismiss_suppresses_this_call_only() {
        let mut watch = MeetingStartWatch::new(Duration::from_secs(5));
        let start = Instant::now();
        let zoom = calls(&[("us.zoom.xos", "Zoom")]);
        watch.tick(start, &zoom, false, true);
        watch.dismiss("us.zoom.xos");
        assert_eq!(watch.tick(at(start, 5), &zoom, false, true), None);
        // 离开后重新加入，视为新通话。
        watch.tick(at(start, 10), &calls(&[]), false, true);
        assert_eq!(watch.tick(at(start, 20), &zoom, false, true), None);
        assert!(watch.tick(at(start, 25), &zoom, false, true).is_some());
    }

    #[test]
    fn end_hanging_up_starts_a_grace_countdown() {
        let start = Instant::now();
        let mut watch = MeetingEndWatch::new(EndConfig::default(), start);
        let zoom = calls(&[("us.zoom.xos", "Zoom")]);
        assert_eq!(watch.tick(at(start, 1), &zoom, true), None);
        // 挂断：进入 30 秒宽限。
        assert_eq!(watch.tick(at(start, 2), &calls(&[]), true), None);
        let pending = watch.pending().expect("应该有挂断倒计时");
        assert_eq!(pending.reason, EndReason::AppLeft("Zoom".into()));
        assert_eq!(pending.deadline, at(start, 32));
        assert_eq!(watch.tick(at(start, 20), &calls(&[]), true), None);
        assert_eq!(
            watch.tick(at(start, 32), &calls(&[]), true),
            Some(EndReason::AppLeft("Zoom".into()))
        );
    }

    #[test]
    fn end_rejoining_within_grace_cancels_the_countdown() {
        let start = Instant::now();
        let mut watch = MeetingEndWatch::new(EndConfig::default(), start);
        let zoom = calls(&[("us.zoom.xos", "Zoom")]);
        watch.tick(at(start, 1), &zoom, true);
        watch.tick(at(start, 2), &calls(&[]), true);
        assert!(watch.pending().is_some());
        watch.tick(at(start, 3), &zoom, true);
        assert!(watch.pending().is_none());
        assert_eq!(watch.tick(at(start, 100), &zoom, true), None);
    }

    #[test]
    fn end_silence_prompts_then_stops() {
        let start = Instant::now();
        let mut watch = MeetingEndWatch::new(EndConfig::default(), start);
        assert_eq!(watch.tick(at(start, 599), &calls(&[]), true), None);
        assert_eq!(watch.tick(at(start, 600), &calls(&[]), true), None);
        let pending = watch.pending().expect("应该有静音提醒");
        assert_eq!(pending.reason, EndReason::Silence);
        assert_eq!(pending.deadline, at(start, 660));
        assert_eq!(watch.tick(at(start, 659), &calls(&[]), true), None);
        assert_eq!(
            watch.tick(at(start, 660), &calls(&[]), true),
            Some(EndReason::Silence)
        );
    }

    #[test]
    fn end_silence_can_stop_directly_or_be_ignored() {
        let start = Instant::now();
        let direct = EndConfig {
            silence: Silence::End,
            ..EndConfig::default()
        };
        let mut watch = MeetingEndWatch::new(direct, start);
        assert_eq!(
            watch.tick(at(start, 600), &calls(&[]), true),
            Some(EndReason::Silence)
        );

        let off = EndConfig {
            silence: Silence::Off,
            ..EndConfig::default()
        };
        let mut watch = MeetingEndWatch::new(off, start);
        assert_eq!(watch.tick(at(start, 10_000), &calls(&[]), true), None);
        assert!(watch.pending().is_none());
    }

    #[test]
    fn end_silence_does_not_count_while_the_app_is_still_in_a_call() {
        let start = Instant::now();
        let mut watch = MeetingEndWatch::new(EndConfig::default(), start);
        let zoom = calls(&[("us.zoom.xos", "Zoom")]);
        assert_eq!(watch.tick(at(start, 1000), &zoom, true), None);
        assert!(watch.pending().is_none());
    }

    #[test]
    fn end_nobody_spoke_stops_an_empty_meeting() {
        let start = Instant::now();
        let mut watch = MeetingEndWatch::new(EndConfig::default(), start);
        assert_eq!(watch.tick(at(start, 599), &calls(&[]), false), None);
        assert_eq!(
            watch.tick(at(start, 600), &calls(&[]), false),
            Some(EndReason::NobodySpoke)
        );
    }

    #[test]
    fn end_heard_cancels_a_silence_prompt() {
        let start = Instant::now();
        let mut watch = MeetingEndWatch::new(EndConfig::default(), start);
        watch.tick(at(start, 600), &calls(&[]), true);
        assert!(watch.pending().is_some());
        watch.heard(at(start, 610));
        assert!(watch.pending().is_none());
        assert_eq!(watch.tick(at(start, 700), &calls(&[]), true), None);
    }

    #[test]
    fn end_keep_going_resets_the_meeting() {
        let start = Instant::now();
        let mut watch = MeetingEndWatch::new(EndConfig::default(), start);
        let zoom = calls(&[("us.zoom.xos", "Zoom")]);
        watch.tick(at(start, 1), &zoom, true);
        watch.tick(at(start, 2), &calls(&[]), true);
        assert!(watch.pending().is_some());
        watch.keep_going(at(start, 10));
        assert!(watch.pending().is_none());
        // 应用早已挂断，但记录已清空，不再判挂断。
        assert_eq!(watch.tick(at(start, 20), &calls(&[]), true), None);
    }

    #[test]
    fn silence_setting_parses_leniently() {
        assert_eq!(Silence::parse("Prompt"), Silence::Prompt);
        assert_eq!(Silence::parse("End"), Silence::End);
        assert_eq!(Silence::parse("off"), Silence::Off);
        assert_eq!(Silence::parse(""), Silence::Prompt);
        assert_eq!(Silence::parse("whatever"), Silence::Prompt);
    }
}
