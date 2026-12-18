//! Numerical layout and routing kernels with native QuickJS and WebAssembly bindings.
#![forbid(unsafe_code)]
pub mod layered;
mod number;
#[cfg(feature = "quickjs")]
pub mod quickjs_layered;
#[cfg(feature = "quickjs")]
pub mod quickjs_route;
pub mod route_path;
mod util;
#[cfg(target_arch = "wasm32")]
mod wasm;
use layered::{Kind, LEdge};
impl TryFrom<u8> for Kind {
    type Error = &'static str;
    fn try_from(value: u8) -> Result<Self, Self::Error> {
        match value {
            0 => Ok(Self::Node),
            1 => Ok(Self::Dummy),
            2 => Ok(Self::Label),
            3 => Ok(Self::StartPort),
            4 => Ok(Self::EndPort),
            _ => Err("invalid node kind"),
        }
    }
}
impl From<Kind> for u8 {
    fn from(value: Kind) -> Self {
        value as u8
    }
}
mod nullable_float {
    use serde::{Deserialize, Deserializer, Serializer};
    pub fn serialize<S: Serializer>(value: &f64, s: S) -> Result<S::Ok, S::Error> {
        if value.is_nan() {
            s.serialize_none()
        } else {
            s.serialize_f64(*value)
        }
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<f64, D::Error> {
        Ok(Option::<f64>::deserialize(d)?.unwrap_or(f64::NAN))
    }
}
pub(crate) fn validate_layout(
    n: usize,
    edges: &[LEdge],
    groups: Option<&layered::LayeredGroups>,
) -> Result<(), String> {
    if edges.iter().any(|e| e.tail >= n || e.head >= n) {
        return Err("edge endpoint out of bounds".into());
    }
    if let Some(groups) = groups {
        if groups.of.len() != n
            || groups
                .of
                .iter()
                .chain(&groups.parent)
                .any(|&g| g < -1 || g >= groups.parent.len() as isize)
        {
            return Err("invalid layout groups".into());
        }
        for start in 0..groups.parent.len() {
            let mut p = start as isize;
            for step in 0..=groups.parent.len() {
                if p < 0 {
                    break;
                }
                if step == groups.parent.len() {
                    return Err("cyclic group parents".into());
                }
                p = groups.parent[p as usize];
            }
        }
    }
    Ok(())
}
