//! Pure Rust translation of routePath() from Pele's src/svg/edges.ts.
use crate::{layered::ease, number::push_num, util::js};
use serde::Serialize;
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct EdgePath {
    pub tokens: Option<Vec<f64>>,
    pub d: String,
    pub sx: f64,
    pub sy: f64,
    pub sdx: f64,
    pub sdy: f64,
    pub ex: f64,
    pub ey: f64,
    pub edx: f64,
    pub edy: f64,
}

const CORNER: f64 = 12.0;
const HANDLE: f64 = 0.62;
const LEAD: f64 = 6.0;
pub fn default_reach(trim: f64) -> f64 {
    if trim > 0.0 { trim + LEAD } else { 0.0 }
}

/// Builds the path for a route of x, y, axis triples, trimming both ends to leave room for
/// markers. See Pele's comment on `routePath` for how bends and turns are drawn.
/// `start_reach` and `end_reach` are Pele's optional arguments; pass [`default_reach`] of the
/// trim for its defaults.
pub fn route_path(
    route: &[f64],
    curve: Option<&str>,
    start_trim: f64,
    end_trim: f64,
    start_reach: f64,
    end_reach: f64,
) -> EdgePath {
    let linear = curve == Some("linear");
    let stepped = matches!(curve, Some("step" | "stepBefore" | "stepAfter"));
    let mut xs: Vec<f64> = Vec::new();
    let mut ys: Vec<f64> = Vec::new();
    let mut axes: Vec<f64> = Vec::new();
    let near =
        |ax: f64, ay: f64, bx: f64, by: f64| (ax - bx).abs() < 0.01 && (ay - by).abs() < 0.01;
    let mut i = 0;
    while i + 2 < route.len() {
        let x = route[i];
        let y = route[i + 1];
        let axis = route[i + 2];
        // A stepped route turns at right angles where a smooth one would curve.
        if stepped && !xs.is_empty() {
            let last = xs.len() - 1;
            if (x - xs[last]).abs() >= 0.01 && (y - ys[last]).abs() >= 0.01 {
                let px = xs[last];
                let py = ys[last];
                let my = match curve {
                    Some("stepBefore") => py,
                    Some("stepAfter") => y,
                    _ => (py + y) / 2.0,
                };
                let mx = match curve {
                    Some("stepBefore") => px,
                    Some("stepAfter") => x,
                    _ => (px + x) / 2.0,
                };
                let turns = if axis == 0.0 {
                    [px, my, x, my]
                } else {
                    [mx, py, mx, y]
                };
                let mut k = 0;
                while k < 4 {
                    if !(near(turns[k], turns[k + 1], px, py) || near(turns[k], turns[k + 1], x, y))
                    {
                        xs.push(turns[k]);
                        ys.push(turns[k + 1]);
                        axes.push(axis);
                    }
                    k += 2;
                }
            }
        }
        xs.push(x);
        ys.push(y);
        axes.push(axis);
        i += 3;
    }
    let mut last = xs.len() - 1;
    let aligned = |xs: &[f64], ys: &[f64], i: usize| {
        (xs[i] - xs[i - 1]).abs() < 0.01 || (ys[i] - ys[i - 1]).abs() < 0.01
    };
    let straight = |xs: &[f64], ys: &[f64], i: usize| linear || aligned(xs, ys, i);
    // The way the route heads from point i to point j: along the flow where an S joins them.
    let unit = |xs: &[f64], ys: &[f64], i: usize, j: usize, axis: f64| -> (f64, f64) {
        if !straight(xs, ys, i.max(j)) {
            return if axis == 0.0 {
                (0.0, nonzero_sign(ys[j] - ys[i]))
            } else {
                (nonzero_sign(xs[j] - xs[i]), 0.0)
            };
        }
        let dx = xs[j] - xs[i];
        let dy = ys[j] - ys[i];
        let h = dx.hypot(dy);
        let len = if h == 0.0 || h.is_nan() { 1.0 } else { h };
        (dx / len, dy / len)
    };
    let (sdx, sdy) = unit(&xs, &ys, 0, 1, axes[1]);
    let (edx, edy) = unit(&xs, &ys, last - 1, last, axes[last]);
    let sx = xs[0];
    let sy = ys[0];
    let ex = xs[last];
    let ey = ys[last];
    xs[0] += sdx * start_trim;
    ys[0] += sdy * start_trim;
    xs[last] -= edx * end_trim;
    ys[last] -= edy * end_trim;
    let length =
        |xs: &[f64], ys: &[f64], i: usize| (xs[i] - xs[i - 1]).abs() + (ys[i] - ys[i - 1]).abs();
    // Whether the route turns a corner at point i, from running one way to running the other.
    let turns = |xs: &[f64], ys: &[f64], i: usize, last: usize| -> bool {
        !linear
            && i > 0
            && i < last
            && aligned(xs, ys, i)
            && aligned(xs, ys, i + 1)
            && length(xs, ys, i) >= 0.01
            && length(xs, ys, i + 1) >= 0.01
            && (((xs[i] - xs[i - 1]).abs() < 0.01) != ((xs[i + 1] - xs[i]).abs() < 0.01))
    };
    // An edge that curves into a marker runs straight for a little way first, where it has
    // the room, so that the marker does not sit on the bend.
    let along = |xs: &[f64], ys: &[f64], i: usize, ux: f64, uy: f64| {
        (xs[i] - xs[i - 1]).abs() * ux.abs() + (ys[i] - ys[i - 1]).abs() * uy.abs()
    };
    let lead = |reach: f64, trim: f64, run: f64| -> f64 {
        let room = js::min(js::max(0.0, reach - LEAD - trim), run / 4.0);
        room + js::min(reach - trim - room, (run - room) / 4.0)
    };
    let arrives =
        if end_reach > end_trim && (!straight(&xs, &ys, last) || turns(&xs, &ys, last - 1, last)) {
            lead(end_reach, end_trim, along(&xs, &ys, last, edx, edy))
        } else {
            0.0
        };
    let leaves = if start_reach > start_trim && (!straight(&xs, &ys, 1) || turns(&xs, &ys, 1, last))
    {
        lead(start_reach, start_trim, along(&xs, &ys, 1, sdx, sdy))
    } else {
        0.0
    };
    if arrives >= 1.0 {
        let (x, y, a) = (
            xs[last] - edx * arrives,
            ys[last] - edy * arrives,
            axes[last],
        );
        xs.insert(last, x);
        ys.insert(last, y);
        axes.insert(last, a);
        last += 1;
    }
    if leaves >= 1.0 {
        let (x, y, a) = (xs[0] + sdx * leaves, ys[0] + sdy * leaves, axes[1]);
        xs.insert(1, x);
        ys.insert(1, y);
        axes.insert(1, a);
        last += 1;
    }

    let mut tokens = vec![77.0, 2.0, written(xs[0]), written(ys[0])];
    let mut d = String::with_capacity(16 + 24 * last);
    d.push('M');
    push_num(&mut d, xs[0]);
    d.push(',');
    push_num(&mut d, ys[0]);
    let mut at_x = xs[0];
    let mut at_y = ys[0];
    let line_to =
        |d: &mut String, tokens: &mut Vec<f64>, at_x: &mut f64, at_y: &mut f64, x: f64, y: f64| {
            if near(x, y, *at_x, *at_y) {
                return;
            }
            tokens.extend([76.0, 2.0, written(x), written(y)]);
            d.push('L');
            push_num(d, x);
            d.push(',');
            push_num(d, y);
            *at_x = x;
            *at_y = y;
        };
    // `C` and `Q` segments: pairs of coordinates, the first with the command letter.
    let curve_to = |d: &mut String, tokens: &mut Vec<f64>, command: char, points: &[f64]| {
        tokens.extend([command as u8 as f64, points.len() as f64]);
        tokens.extend(points.iter().map(|&v| written(v)));
        d.push(command);
        for (i, &p) in points.iter().enumerate() {
            if i > 0 {
                d.push(if i % 2 == 0 { ' ' } else { ',' });
            }
            push_num(d, p);
        }
    };
    for i in 1..=last {
        let x = xs[i];
        let y = ys[i];
        if !straight(&xs, &ys, i) {
            let down = axes[i] == 0.0;
            let along_d = if down { y - at_y } else { x - at_x };
            let k = along_d.abs() * ease(if down { x - at_x } else { y - at_y }, along_d);
            let ux = if down { 0.0 } else { js::sign(along_d) * k };
            let uy = if down { js::sign(along_d) * k } else { 0.0 };
            curve_to(
                &mut d,
                &mut tokens,
                'C',
                &[at_x + ux, at_y + uy, x - ux, y - uy, x, y],
            );
            at_x = x;
            at_y = y;
            continue;
        }
        if !turns(&xs, &ys, i, last) {
            // A point part of the way along one straight run adds nothing to the path.
            if i < last
                && aligned(&xs, &ys, i)
                && aligned(&xs, &ys, i + 1)
                && (x - xs[i - 1]) * (xs[i + 1] - x) + (y - ys[i - 1]) * (ys[i + 1] - y) > 0.0
            {
                continue;
            }
            line_to(&mut d, &mut tokens, &mut at_x, &mut at_y, x, y);
            continue;
        }
        // How much of the leg before the turn and of the leg after it the turn takes: all of
        // one that ends at a node, short of the straight run into a marker, and half of one it
        // shares.
        let mut before = if turns(&xs, &ys, i - 1, last) {
            length(&xs, &ys, i) / 2.0
        } else {
            length(&xs, &ys, i)
        };
        let mut after = if turns(&xs, &ys, i + 1, last) {
            length(&xs, &ys, i + 1) / 2.0
        } else {
            length(&xs, &ys, i + 1)
        };
        if stepped {
            let m = js::min(CORNER, js::min(before, after));
            before = m;
            after = m;
        }
        let (ux, uy) = unit(&xs, &ys, i - 1, i, axes[i]);
        let (vx, vy) = unit(&xs, &ys, i, i + 1, axes[i + 1]);
        line_to(
            &mut d,
            &mut tokens,
            &mut at_x,
            &mut at_y,
            x - ux * before,
            y - uy * before,
        );
        at_x = x + vx * after;
        at_y = y + vy * after;
        if stepped {
            curve_to(&mut d, &mut tokens, 'Q', &[x, y, at_x, at_y]);
        } else {
            curve_to(
                &mut d,
                &mut tokens,
                'C',
                &[
                    x - ux * before * (1.0 - HANDLE),
                    y - uy * before * (1.0 - HANDLE),
                    x + vx * after * (1.0 - HANDLE),
                    y + vy * after * (1.0 - HANDLE),
                    at_x,
                    at_y,
                ],
            );
        }
    }
    EdgePath {
        tokens: Some(tokens),
        d,
        sx,
        sy,
        sdx: -sdx,
        sdy: -sdy,
        ex,
        ey,
        edx,
        edy,
    }
}

fn written(v: f64) -> f64 {
    let n = js::round(v * 100.0);
    if n == 0.0 { 0.0 } else { n / 100.0 }
}

/// `Math.sign(v) || 1`
fn nonzero_sign(v: f64) -> f64 {
    let s = js::sign(v);
    if s == 0.0 || s.is_nan() { 1.0 } else { s }
}
