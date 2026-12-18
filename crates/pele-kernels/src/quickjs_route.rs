//! Direct, per-call QuickJS transport. Copy numeric input once; no JSON or JS-backed computation.
use rquickjs::{
    Ctx, Exception, Object, Result, Value,
    function::{FromParams, IntoJsFunc, ParamRequirement, Params},
};
use std::sync::{
    Arc,
    atomic::{AtomicUsize, Ordering},
};
type Args = (Vec<f64>, u8, f64, f64, Option<f64>, Option<f64>);
/// A scoped rquickjs callable, without capturing/rooting its own JS context.
pub struct RoutePath {
    pub calls: Arc<AtomicUsize>,
}
impl<'js> IntoJsFunc<'js, Args> for RoutePath {
    fn param_requirements() -> ParamRequirement {
        Args::param_requirements()
    }
    fn call(&self, params: Params<'_, 'js>) -> Result<Value<'js>> {
        let ctx = params.ctx().clone();
        let (route, curve, start, end, start_reach, end_reach) =
            Args::from_params(&mut params.access())?;
        self.calls.fetch_add(1, Ordering::Relaxed);
        Ok(route_path(ctx, route, curve, start, end, start_reach, end_reach)?.into_value())
    }
}

/// Curve codes are local transport data: 0 smooth, 1 linear, 2 step,
/// 3 stepBefore, 4 stepAfter. JS callers retain the original routePath signature.
#[allow(clippy::too_many_arguments)]
fn route_path<'js>(
    ctx: Ctx<'js>,
    route: Vec<f64>,
    curve: u8,
    start_trim: f64,
    end_trim: f64,
    start_reach: Option<f64>,
    end_reach: Option<f64>,
) -> Result<Object<'js>> {
    if route.len() < 6 || !route.len().is_multiple_of(3) {
        return Err(Exception::throw_message(
            &ctx,
            "route must contain at least two x/y/axis triples",
        ));
    }
    let curve = match curve {
        1 => Some("linear"),
        2 => Some("step"),
        3 => Some("stepBefore"),
        4 => Some("stepAfter"),
        _ => None,
    };
    let path = crate::route_path::route_path(
        &route,
        curve,
        start_trim,
        end_trim,
        start_reach.unwrap_or_else(|| crate::route_path::default_reach(start_trim)),
        end_reach.unwrap_or_else(|| crate::route_path::default_reach(end_trim)),
    );
    let result = Object::new(ctx)?;
    result.set("d", path.d)?;
    result.set("tokens", path.tokens)?;
    result.set("sx", path.sx)?;
    result.set("sy", path.sy)?;
    result.set("sdx", path.sdx)?;
    result.set("sdy", path.sdy)?;
    result.set("ex", path.ex)?;
    result.set("ey", path.ey)?;
    result.set("edx", path.edx)?;
    result.set("edy", path.edy)?;
    Ok(result)
}
