//! 跨会议声纹库：本地记住每个人的声纹特征，下一场会议自动认出老面孔。
//!
//! 只保存归一化后的声纹向量（CAM++ 特征），不保留任何录音。文件是
//! `~/Library/Application Support/HuiYi/voice-library.json`，与 C# 版同名同结构。
//! 参考实现：`huiyi/src/HuiYi.Core/VoiceLibrary.cs`。

use crate::log;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// 认出老面孔的相似度下限；低于它宁可标成「发言人 N」。
pub const DEFAULT_MIN_SIM: f32 = 0.62;
/// 与第二像的人至少差这么多，含糊时不猜。
pub const DEFAULT_MARGIN: f32 = 0.05;
/// 融合声纹时旧样本最多按 10 份计，避免老画像永远不更新。
const MAX_MERGE_WEIGHT: u32 = 10;
/// 样本数上限，只用于展示与融合权重。
const MAX_SAMPLES: u32 = 100;

/// 一个人记住的声纹：归一化向量 + 名字。
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VoiceProfile {
    pub id: String,
    pub name: String,
    pub embedding: Vec<f32>,
    pub samples: u32,
    #[serde(with = "crate::session::iso8601")]
    pub updated_at: DateTime<Utc>,
}

impl VoiceProfile {
    fn clone_without_embedding(&self) -> Self {
        Self {
            id: self.id.clone(),
            name: self.name.clone(),
            embedding: Vec::new(),
            samples: self.samples,
            updated_at: self.updated_at,
        }
    }
}

/// 改名失败的原因，交给界面给出可读提示。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RenameError {
    EmptyName,
    DuplicateName,
    NotFound,
    SaveFailed,
}

impl RenameError {
    pub fn message(self) -> &'static str {
        match self {
            RenameError::EmptyName => "声纹名称不能为空",
            RenameError::DuplicateName => "已经有同名的声纹了",
            RenameError::NotFound => "这条声纹已不存在",
            RenameError::SaveFailed => "声纹库保存失败",
        }
    }
}

/// 本地声纹库；所有修改都落盘。
pub struct VoiceLibrary {
    path: PathBuf,
    profiles: Mutex<Vec<VoiceProfile>>,
}

impl VoiceLibrary {
    /// 默认位置：数据目录下的 `voice-library.json`。
    pub fn from_paths() -> Self {
        Self::load(crate::paths::paths().roaming.join("voice-library.json"))
    }

    pub fn load(path: PathBuf) -> Self {
        let profiles = match fs::read_to_string(&path) {
            Ok(text) => match serde_json::from_str::<Vec<VoiceProfile>>(&text) {
                Ok(loaded) => loaded
                    .into_iter()
                    .filter(|profile| {
                        !profile.name.trim().is_empty() && !profile.embedding.is_empty()
                    })
                    .collect(),
                Err(error) => {
                    log::debug(format!("voices: 声纹库解析失败 ({error})"));
                    Vec::new()
                }
            },
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(error) => {
                log::debug(format!("voices: 声纹库读取失败 ({error})"));
                Vec::new()
            }
        };
        Self {
            path,
            profiles: Mutex::new(profiles),
        }
    }

    /// 给界面用：不带向量，避免把 192 维特征送进 WebView。
    pub fn summaries(&self) -> Vec<VoiceProfile> {
        let profiles = match self.profiles.lock() {
            Ok(profiles) => profiles,
            Err(poisoned) => poisoned.into_inner(),
        };
        let mut list: Vec<VoiceProfile> = profiles
            .iter()
            .map(VoiceProfile::clone_without_embedding)
            .collect();
        list.sort_by(|a, b| {
            a.name
                .to_lowercase()
                .cmp(&b.name.to_lowercase())
                .then(a.id.cmp(&b.id))
        });
        list
    }

    pub fn count(&self) -> usize {
        self.profiles
            .lock()
            .map(|profiles| profiles.len())
            .unwrap_or(0)
    }

    pub fn is_empty(&self) -> bool {
        self.count() == 0
    }

    pub fn has_name(&self, name: &str) -> bool {
        let clean = name.trim();
        if clean.is_empty() {
            return false;
        }
        self.profiles
            .lock()
            .map(|profiles| {
                profiles
                    .iter()
                    .any(|profile| profile.name.eq_ignore_ascii_case(clean))
            })
            .unwrap_or(false)
    }

    /// 记住一个人的声纹；同名时按样本数加权融合。
    pub fn enroll(&self, name: &str, embedding: &[f32]) -> Option<VoiceProfile> {
        let clean = name.trim();
        if clean.is_empty() {
            return None;
        }
        let normalized = normalize(embedding)?;
        let mut profiles = self.profiles.lock().ok()?;
        let updated = match profiles
            .iter_mut()
            .find(|profile| profile.name.eq_ignore_ascii_case(clean))
        {
            Some(existing) if existing.embedding.len() == normalized.len() => {
                let weight = existing.samples.clamp(1, MAX_MERGE_WEIGHT);
                let merged: Vec<f32> = existing
                    .embedding
                    .iter()
                    .zip(&normalized)
                    .map(|(old, new)| old * weight as f32 + new)
                    .collect();
                existing.embedding = normalize(&merged).unwrap_or(normalized);
                existing.samples = (existing.samples + 1).min(MAX_SAMPLES);
                existing.name = clean.to_string();
                existing.updated_at = Utc::now();
                existing.clone_without_embedding()
            }
            _ => {
                profiles.retain(|profile| !profile.name.eq_ignore_ascii_case(clean));
                let profile = VoiceProfile {
                    id: new_id(),
                    name: clean.to_string(),
                    embedding: normalized,
                    samples: 1,
                    updated_at: Utc::now(),
                };
                let summary = profile.clone_without_embedding();
                profiles.push(profile);
                summary
            }
        };
        if !save(&self.path, &profiles) {
            return None;
        }
        Some(updated)
    }

    pub fn rename(&self, id: &str, name: &str) -> Result<(), RenameError> {
        let clean = name.trim();
        if clean.is_empty() {
            return Err(RenameError::EmptyName);
        }
        let mut profiles = self
            .profiles
            .lock()
            .map_err(|_| RenameError::SaveFailed)?;
        let Some(index) = profiles.iter().position(|profile| profile.id == id) else {
            return Err(RenameError::NotFound);
        };
        let duplicate = profiles
            .iter()
            .any(|profile| profile.id != id && profile.name.eq_ignore_ascii_case(clean));
        if duplicate {
            return Err(RenameError::DuplicateName);
        }
        if profiles[index].name == clean {
            return Ok(());
        }
        let previous_name = profiles[index].name.clone();
        let previous_update = profiles[index].updated_at;
        profiles[index].name = clean.to_string();
        profiles[index].updated_at = Utc::now();
        if !save(&self.path, &profiles) {
            profiles[index].name = previous_name;
            profiles[index].updated_at = previous_update;
            return Err(RenameError::SaveFailed);
        }
        Ok(())
    }

    /// 把 `from_id` 合进 `into_id`，保留目标的 id 与名字。
    pub fn merge(&self, from_id: &str, into_id: &str) -> bool {
        if from_id == into_id {
            return false;
        }
        let Ok(mut profiles) = self.profiles.lock() else {
            return false;
        };
        let Some(source) = profiles.iter().find(|profile| profile.id == from_id).cloned() else {
            return false;
        };
        let Some(target) = profiles.iter().find(|profile| profile.id == into_id).cloned() else {
            return false;
        };
        if source.embedding.len() != target.embedding.len() {
            return false;
        }
        let weighted = weighted_centroid(
            &target.embedding,
            target.samples,
            &source.embedding,
            source.samples,
        );
        let samples = target.samples.saturating_add(source.samples).min(MAX_SAMPLES);
        profiles.retain(|profile| profile.id != from_id);
        if let Some(profile) = profiles.iter_mut().find(|profile| profile.id == into_id) {
            profile.embedding = weighted;
            profile.samples = samples;
            profile.updated_at = Utc::now();
        }
        save(&self.path, &profiles)
    }

    pub fn remove(&self, id: &str) -> bool {
        let Ok(mut profiles) = self.profiles.lock() else {
            return false;
        };
        let before = profiles.len();
        profiles.retain(|profile| profile.id != id);
        if profiles.len() == before {
            return false;
        }
        save(&self.path, &profiles)
    }

    /// 找出最像的人：相似度够高，且明显领先第二名。
    pub fn match_embedding(&self, embedding: &[f32]) -> Option<VoiceProfile> {
        if embedding.is_empty() {
            return None;
        }
        let probe = normalize(embedding)?;
        let profiles = self.profiles.lock().ok()?;
        if profiles.is_empty() {
            return None;
        }
        let mut best: Option<&VoiceProfile> = None;
        let mut best_sim = -1.0f32;
        let mut second_sim = -1.0f32;
        for profile in profiles.iter() {
            if profile.embedding.len() != probe.len() {
                continue;
            }
            let sim: f32 = probe
                .iter()
                .zip(&profile.embedding)
                .map(|(a, b)| a * b)
                .sum();
            if sim > best_sim {
                second_sim = best_sim;
                best_sim = sim;
                best = Some(profile);
            } else if sim > second_sim {
                second_sim = sim;
            }
        }
        let best = best?;
        if best_sim < DEFAULT_MIN_SIM {
            return None;
        }
        if profiles.len() > 1 && second_sim >= 0.0 && best_sim - second_sim < DEFAULT_MARGIN {
            return None;
        }
        let mut matched = best.clone();
        matched.embedding.clear();
        Some(matched)
    }
}

/// 归一化；零向量返回 None。
pub fn normalize(vector: &[f32]) -> Option<Vec<f32>> {
    let square: f64 = vector
        .iter()
        .map(|value| (*value as f64) * (*value as f64))
        .sum();
    if square <= 1e-12 {
        return None;
    }
    let inverse = (1.0 / square.sqrt()) as f32;
    Some(vector.iter().map(|value| value * inverse).collect())
}

fn weighted_centroid(
    previous: &[f32],
    previous_samples: u32,
    incoming: &[f32],
    incoming_samples: u32,
) -> Vec<f32> {
    let a = previous_samples.clamp(1, MAX_MERGE_WEIGHT) as f32;
    let b = incoming_samples.clamp(1, MAX_MERGE_WEIGHT) as f32;
    let sum: Vec<f32> = previous
        .iter()
        .zip(incoming)
        .map(|(old, new)| old * a + new * b)
        .collect();
    normalize(&sum).unwrap_or_else(|| incoming.to_vec())
}

fn new_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()[..12].to_string()
}

fn save(path: &Path, profiles: &[VoiceProfile]) -> bool {
    let Some(parent) = path.parent() else {
        return false;
    };
    if let Err(error) = fs::create_dir_all(parent) {
        log::debug(format!("voices: 声纹库目录创建失败 ({error})"));
        return false;
    }
    let temp = path.with_extension("json.tmp");
    let json = match serde_json::to_string(profiles) {
        Ok(json) => json,
        Err(error) => {
            log::debug(format!("voices: 声纹库序列化失败 ({error})"));
            return false;
        }
    };
    if let Err(error) = fs::write(&temp, json).and_then(|_| fs::rename(&temp, path)) {
        log::debug(format!("voices: 声纹库保存失败 ({error})"));
        return false;
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn library() -> (tempfile::TempDir, VoiceLibrary) {
        let dir = tempdir().unwrap();
        let library = VoiceLibrary::load(dir.path().join("voice-library.json"));
        (dir, library)
    }

    #[test]
    fn enrolls_and_survives_a_reload() {
        let (_dir, library) = library();
        assert!(library.enroll("小王", &[0.6, 0.8]).is_some());
        assert!(library.enroll("李娜", &[0.0, 1.0]).is_some());
        assert_eq!(library.count(), 2);
        assert!(library.has_name("小王"));
        assert!(library.has_name(" 小王 "));
        assert!(!library.has_name(""));

        let path = library.path.clone();
        let reopened = VoiceLibrary::load(path);
        assert_eq!(reopened.count(), 2);
        assert!(reopened.has_name("李娜"));
    }

    #[test]
    fn enrolling_the_same_name_merges_the_voiceprint() {
        let (_dir, library) = library();
        let first = library.enroll("小王", &[1.0, 0.0]).unwrap();
        let second = library.enroll("小王", &[0.8, 0.2]).unwrap();
        assert_eq!(first.id, second.id);
        assert_eq!(library.count(), 1);
        assert_eq!(second.samples, 2);
        // 融合后仍指向原来的方向。
        let matched = library.match_embedding(&[1.0, 0.0]).unwrap();
        assert_eq!(matched.name, "小王");
    }

    #[test]
    fn match_needs_a_clear_winner() {
        let (_dir, first_library) = library();
        first_library.enroll("小王", &[1.0, 0.0]);
        first_library.enroll("李娜", &[0.99, 0.14]);
        // 两个画像太像，拿不准就不猜。
        assert!(first_library.match_embedding(&[1.0, 0.0]).is_none());

        let (_second_dir, second_dir) = library();
        second_dir.enroll("小王", &[1.0, 0.0]);
        second_dir.enroll("李娜", &[0.0, 1.0]);
        assert_eq!(
            second_dir.match_embedding(&[0.0, 1.0]).map(|p| p.name),
            Some("李娜".into())
        );
        // 谁都不像时返回空。
        assert!(second_dir.match_embedding(&[0.6, -0.8]).is_none());
    }

    #[test]
    fn rename_rejects_empty_and_duplicate_names() {
        let (_dir, library) = library();
        let wang = library.enroll("小王", &[1.0, 0.0]).unwrap();
        let li = library.enroll("李娜", &[0.0, 1.0]).unwrap();
        assert_eq!(library.rename(&wang.id, "  "), Err(RenameError::EmptyName));
        assert_eq!(
            library.rename(&wang.id, "李娜"),
            Err(RenameError::DuplicateName)
        );
        assert_eq!(
            library.rename("missing", "老王"),
            Err(RenameError::NotFound)
        );
        assert_eq!(library.rename(&wang.id, "老王"), Ok(()));
        assert!(library.has_name("老王"));
        assert_eq!(library.rename(&li.id, "李娜"), Ok(()));
    }

    #[test]
    fn merge_keeps_the_target_and_removes_the_source() {
        let (_dir, library) = library();
        let wang = library.enroll("小王", &[1.0, 0.0]).unwrap();
        let alias = library.enroll("王同学", &[0.9, 0.1]).unwrap();
        assert!(library.merge(&alias.id, &wang.id));
        assert_eq!(library.count(), 1);
        assert!(library.has_name("小王"));
        assert!(!library.has_name("王同学"));
        let merged = library.match_embedding(&[0.95, 0.05]).unwrap();
        assert_eq!(merged.id, wang.id);
        assert_eq!(merged.samples, 2);
    }

    #[test]
    fn remove_drops_the_profile() {
        let (_dir, library) = library();
        let wang = library.enroll("小王", &[1.0, 0.0]).unwrap();
        assert!(library.remove(&wang.id));
        assert_eq!(library.count(), 0);
        assert!(!library.remove(&wang.id));
    }

    #[test]
    fn zero_vectors_cannot_be_enrolled() {
        let (_dir, library) = library();
        assert!(library.enroll("没人", &[0.0, 0.0]).is_none());
        assert_eq!(library.count(), 0);
        assert!(normalize(&[0.0, 0.0]).is_none());
        assert!(normalize(&[3.0, 4.0]).is_some());
    }
}
