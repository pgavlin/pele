//! Narrow bulk snapshot/copy-back binding for layered(), without JSON.
use crate::layered::{Kind, LEdge, LNode, LayeredGroups, LayeredOptions};
use rquickjs::{
    Ctx, Exception, Object, Result, Value,
    function::{FromParams, IntoJsFunc, ParamRequirement, Params},
};
use std::sync::{
    Arc,
    atomic::{AtomicUsize, Ordering},
};
type Args<'js> = (Vec<Object<'js>>, Vec<Object<'js>>, Object<'js>);
pub struct Layered {
    pub calls: Arc<AtomicUsize>,
}
impl<'js> IntoJsFunc<'js, Args<'js>> for Layered {
    fn param_requirements() -> ParamRequirement {
        Args::param_requirements()
    }
    fn call(&self, params: Params<'_, 'js>) -> Result<Value<'js>> {
        let ctx = params.ctx().clone();
        let (js_nodes, js_edges, options) = Args::from_params(&mut params.access())?;
        self.calls.fetch_add(1, Ordering::Relaxed);
        let mut nodes = js_nodes
            .iter()
            .map(|n| read_node(&ctx, n))
            .collect::<Result<Vec<_>>>()?;
        let mut edges = js_edges.iter().map(read_edge).collect::<Result<Vec<_>>>()?;
        let options = read_options(&options)?;
        crate::validate_layout(nodes.len(), &edges, options.groups.as_ref())
            .map_err(|e| Exception::throw_message(&ctx, &e))?;
        // No QuickJS access during the numerical algorithm.
        let result = crate::layered::layered(&mut nodes, &mut edges, &options);
        for (js, n) in js_nodes.iter().zip(nodes) {
            write_node(js, n)?;
        }
        for (js, e) in js_edges.iter().zip(edges) {
            write_edge(js, e)?;
        }
        let out = Object::new(ctx)?;
        out.set("width", result.width)?;
        out.set("height", result.height)?;
        if let Some(v) = result.crossings {
            out.set("crossings", v)?;
        }
        if let Some(v) = result.declared {
            out.set("declared", v)?;
        }
        Ok(out.into_value())
    }
}
fn read_node(ctx: &Ctx<'_>, n: &Object<'_>) -> Result<LNode> {
    let kind =
        Kind::try_from(n.get::<_, u8>("kind")?).map_err(|e| Exception::throw_message(ctx, e))?;
    Ok(LNode {
        w: n.get("w")?,
        h: n.get("h")?,
        kind,
        pin: n.get("pin")?,
        hint: n.get("hint")?,
        key: n.get("key")?,
        span: n.get("span")?,
        x: n.get("x")?,
        y: n.get("y")?,
        rank: n.get("rank")?,
    })
}
fn read_edge(e: &Object<'_>) -> Result<LEdge> {
    Ok(LEdge {
        tail: e.get("tail")?,
        head: e.get("head")?,
        minlen: e.get("minlen")?,
        label_w: e.get("labelW")?,
        label_h: e.get("labelH")?,
        tail_dx: e.get("tailDx")?,
        head_dx: e.get("headDx")?,
        tail_fixed: e.get("tailFixed")?,
        head_fixed: e.get("headFixed")?,
        reversed: e.get("reversed")?,
        points: e.get("points")?,
        label_x: e.get("labelX")?,
        label_y: e.get("labelY")?,
    })
}
fn indices(array: Object<'_>) -> Result<Vec<isize>> {
    // Accept the existing Int32Array group fields without JS Array.from().
    let length: usize = array.get("length")?;
    (0..length).map(|i| array.get(i as u32)).collect()
}
fn read_options(o: &Object<'_>) -> Result<LayeredOptions> {
    let groups = o
        .get::<_, Option<Object<'_>>>("groups")?
        .map(|g| -> Result<_> {
            Ok(LayeredGroups {
                of: indices(g.get("of")?)?,
                parent: indices(g.get("parent")?)?,
            })
        })
        .transpose()?;
    Ok(LayeredOptions {
        node_sep: o.get("nodeSep")?,
        edge_sep: o.get("edgeSep")?,
        rank_sep: o.get("rankSep")?,
        port_sep: o.get("portSep")?,
        tracks: o.get::<_, Option<bool>>("tracks")?.unwrap_or(false),
        straight: o.get::<_, Option<bool>>("straight")?.unwrap_or(false),
        apart: o.get::<_, Option<bool>>("apart")?.unwrap_or(false),
        head_room: o.get("headRoom")?,
        groups,
        order_only: o.get::<_, Option<bool>>("orderOnly")?.unwrap_or(false),
    })
}
fn write_node(js: &Object<'_>, n: LNode) -> Result<()> {
    js.set("w", n.w)?;
    js.set("h", n.h)?;
    js.set("kind", u8::from(n.kind))?;
    js.set("pin", n.pin)?;
    js.set("hint", n.hint)?;
    js.set("key", n.key)?;
    js.set("span", n.span)?;
    js.set("x", n.x)?;
    js.set("y", n.y)?;
    js.set("rank", n.rank)
}
fn write_edge(js: &Object<'_>, e: LEdge) -> Result<()> {
    js.set("tail", e.tail)?;
    js.set("head", e.head)?;
    js.set("minlen", e.minlen)?;
    js.set("labelW", e.label_w)?;
    js.set("labelH", e.label_h)?;
    js.set("tailDx", e.tail_dx)?;
    js.set("headDx", e.head_dx)?;
    js.set("tailFixed", e.tail_fixed)?;
    js.set("headFixed", e.head_fixed)?;
    js.set("reversed", e.reversed)?;
    js.set("points", e.points)?;
    js.set("labelX", e.label_x)?;
    js.set("labelY", e.label_y)
}
