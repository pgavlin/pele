//! JSON bindings for Node and browser WebAssembly hosts.
use crate::{
    layered::{self, LEdge, LNode, LayeredOptions, LayeredResult},
    route_path, validate_layout,
};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
struct Request {
    nodes: Vec<LNode>,
    edges: Vec<LEdge>,
    options: LayeredOptions,
}
#[derive(Serialize)]
struct Response {
    nodes: Vec<LNode>,
    edges: Vec<LEdge>,
    result: LayeredResult,
}
// Hint/key NaN sentinels use null at the JSON boundary.
fn layered_json(input: &str) -> Result<String, String> {
    let mut request: Request = serde_json::from_str(input).map_err(|e| e.to_string())?;
    validate_layout(
        request.nodes.len(),
        &request.edges,
        request.options.groups.as_ref(),
    )?;
    let result = layered::layered(&mut request.nodes, &mut request.edges, &request.options);
    serde_json::to_string(&Response {
        nodes: request.nodes,
        edges: request.edges,
        result,
    })
    .map_err(|e| e.to_string())
}

#[wasm_bindgen::prelude::wasm_bindgen(js_name = layeredJson)]
pub fn wasm_layered_json(input: &str) -> Result<String, wasm_bindgen::JsValue> {
    layered_json(input).map_err(|e| wasm_bindgen::JsValue::from_str(&e))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RouteRequest {
    route: Vec<f64>,
    curve: Option<String>,
    start_trim: f64,
    end_trim: f64,
    start_reach: Option<f64>,
    end_reach: Option<f64>,
}
/// One synchronous routePath call; no batching or renderer state.
fn route_path_json(input: &str) -> Result<String, String> {
    let r: RouteRequest = serde_json::from_str(input).map_err(|e| e.to_string())?;
    if r.route.len() < 6 || !r.route.len().is_multiple_of(3) {
        return Err("route must contain at least two x/y/axis triples".into());
    }
    let result = route_path::route_path(
        &r.route,
        r.curve.as_deref(),
        r.start_trim,
        r.end_trim,
        r.start_reach
            .unwrap_or_else(|| route_path::default_reach(r.start_trim)),
        r.end_reach
            .unwrap_or_else(|| route_path::default_reach(r.end_trim)),
    );
    serde_json::to_string(&result).map_err(|e| e.to_string())
}
#[wasm_bindgen::prelude::wasm_bindgen(js_name=routePathJson)]
pub fn wasm_route_path_json(input: &str) -> Result<String, wasm_bindgen::JsValue> {
    route_path_json(input).map_err(|e| wasm_bindgen::JsValue::from_str(&e))
}
