//! Pele's SVG hundredths formatter; integer fast path retained from the earlier port.
use crate::util::js;
fn num_digits(value: f64, buf: &mut [u8; 32]) -> Option<usize> {
    let n = js::round(value * 100.0);
    if n == 0.0 {
        buf[31] = b'0';
        return Some(31);
    }
    let (neg, m) = if n > 0.0 {
        if n < 1e11 {
            (false, n)
        } else {
            return None;
        }
    } else if n > -1e11 {
        (true, -n)
    } else {
        return None;
    };
    // The rounded magnitude is an exact integer below 1e11. Write it once from a stack
    // buffer, avoiding nested Formatter calls and tiny String growth steps.
    let cents = m as u64;
    let mut integer = cents / 100;
    let fraction = (cents % 100) as u8;
    let mut start = buf.len();
    if fraction != 0 {
        if !fraction.is_multiple_of(10) {
            start -= 1;
            buf[start] = b'0' + fraction % 10;
        }
        start -= 1;
        buf[start] = b'0' + fraction / 10;
        start -= 1;
        buf[start] = b'.';
    }
    loop {
        start -= 1;
        buf[start] = b'0' + (integer % 10) as u8;
        integer /= 10;
        if integer == 0 {
            break;
        }
    }
    if neg {
        start -= 1;
        buf[start] = b'-';
    }
    Some(start)
}

pub fn push_num(out: &mut String, value: f64) {
    let mut buf = [0u8; 32];
    if let Some(start) = num_digits(value, &mut buf) {
        out.push_str(&std::str::from_utf8(&buf).expect("decimal ASCII")[start..]);
    } else {
        out.push_str(ryu_js::Buffer::new().format(js::round(value * 100.0) / 100.0));
    }
}
