//! Only the numeric helpers needed by the kernel, retained from the earlier port.
pub mod js {
    pub fn round(x: f64) -> f64 {
        let f = x.floor();
        (if x - f >= 0.5 { f + 1.0 } else { f }).copysign(x)
    }
    pub fn sign(x: f64) -> f64 {
        if x.is_nan() || x == 0.0 {
            x
        } else if x > 0.0 {
            1.0
        } else {
            -1.0
        }
    }
    pub fn max(a: f64, b: f64) -> f64 {
        if a.is_nan() || b.is_nan() {
            f64::NAN
        } else if a == b {
            if a == 0.0 && (a.is_sign_positive() || b.is_sign_positive()) {
                0.0
            } else {
                a
            }
        } else if a > b {
            a
        } else {
            b
        }
    }
    pub fn min(a: f64, b: f64) -> f64 {
        if a.is_nan() || b.is_nan() {
            f64::NAN
        } else if a == b {
            if a == 0.0 && (a.is_sign_negative() || b.is_sign_negative()) {
                -0.0
            } else {
                a
            }
        } else if a < b {
            a
        } else {
            b
        }
    }
    pub fn to_int32(x: f64) -> i32 {
        if !x.is_finite() || x == 0.0 {
            return 0;
        }
        x.trunc().rem_euclid(4294967296.0) as u64 as u32 as i32
    }
}
pub mod math {
    pub fn hypot(a: f64, b: f64) -> f64 {
        let values = [a, b];
        let mut max: f64 = 0.0;
        let mut nan = false;
        for v in values {
            let a = v.abs();
            if a.is_nan() {
                nan = true;
            } else if a > max {
                max = a;
            }
        }
        if max == f64::INFINITY {
            return f64::INFINITY;
        }
        if nan {
            return f64::NAN;
        }
        if max == 0.0 {
            return 0.0;
        }
        let mut sum = 0.0;
        let mut compensation = 0.0;
        for v in values {
            let n = v.abs() / max;
            let summand = n * n - compensation;
            let preliminary = sum + summand;
            compensation = (preliminary - sum) - summand;
            sum = preliminary;
        }
        sum.sqrt() * max
    }
}
