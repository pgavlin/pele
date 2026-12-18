//! Persistent worker for Pele's existing complete-render benchmark protocol.
#![forbid(unsafe_code)]
use rquickjs::{Context, Runtime, function::Func};
use serde_json::{Value, json};
use std::{
    io::{self, BufRead, Write},
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
    time::Instant,
};
struct Engine {
    context: Context,
    _runtime: Runtime,
    calls: Arc<AtomicUsize>,
    path_calls: Arc<AtomicUsize>,
}
impl Engine {
    fn new(bundle: &str, driver: &str, measure: &str) -> Result<Self, String> {
        let runtime = Runtime::new().map_err(|e| e.to_string())?;
        let context = Context::full(&runtime).map_err(|e| e.to_string())?;
        let calls = Arc::new(AtomicUsize::new(0));
        let layout_calls = calls.clone();
        let path_calls = Arc::new(AtomicUsize::new(0));
        let route_calls = path_calls.clone();
        context
            .with(|ctx| -> rquickjs::Result<()> {
                let clock = Instant::now();
                ctx.globals().set(
                    "hostClock",
                    Func::from(move || clock.elapsed().as_secs_f64() * 1000.0),
                )?;
                ctx.globals().set(
                    "hostLayered",
                    Func::from(pele_kernels::quickjs_layered::Layered {
                        calls: layout_calls,
                    }),
                )?;
                ctx.globals().set(
                    "hostRoutePath",
                    Func::from(pele_kernels::quickjs_route::RoutePath { calls: route_calls }),
                )?;
                ctx.eval::<(), _>("globalThis.performance={now:hostClock};")?;
                ctx.eval::<(), _>(bundle)?;
                ctx.eval::<(), _>(driver)?;
                ctx.eval::<(), _>(format!("globalThis.benchMeasure=({measure});"))?;
                Ok(())
            })
            .map_err(|e| e.to_string())?;
        Ok(Self {
            context,
            _runtime: runtime,
            calls,
            path_calls,
        })
    }
    fn request(&self, request: &Value) -> Result<Value, String> {
        let before = self.calls.load(Ordering::Relaxed);
        let paths_before = self.path_calls.load(Ordering::Relaxed);
        let response=self.context.with(|ctx|->rquickjs::Result<String>{
   ctx.globals().set("benchInput",json!({"inputs":request["inputs"],"options":request["options"]}).to_string())?;
   ctx.eval::<(),_>("benchRunner.load(benchInput);")?;
   if request["op"]=="check" {return ctx.eval("benchRunner.check()");}
   ctx.globals().set("benchSettings",request.to_string())?;
   ctx.eval("JSON.stringify((()=>{const c=JSON.parse(benchSettings);return benchMeasure(()=>benchRunner.run(),c.budget,c.minimum,c.warmup_ms??0);})())")
  }).map_err(|e|e.to_string())?;
        let mut value: Value = serde_json::from_str(&response).map_err(|e| e.to_string())?;
        if request["op"] == "measure" {
            value["kernel_calls"] = json!(self.calls.load(Ordering::Relaxed) - before);
            value["route_path_calls"] =
                json!(self.path_calls.load(Ordering::Relaxed) - paths_before);
        }
        Ok(value)
    }
}
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut engines: Option<(Engine, Engine)> = None;
    let mut out = io::stdout().lock();
    for line in io::stdin().lock().lines() {
        let line = line?;
        let result = (|| -> Result<Value, String> {
            let r: Value = serde_json::from_str(&line).map_err(|e| e.to_string())?;
            let text = |key: &str| r[key].as_str().ok_or_else(|| format!("Missing {key}"));
            match r["op"].as_str() {
                Some("init") => {
                    if engines.is_some() {
                        return Err("Already initialized".into());
                    }
                    let start = Instant::now();
                    let js = Engine::new(text("bundle")?, text("driver")?, text("measure")?)?;
                    let js_ms = start.elapsed().as_secs_f64() * 1000.0;
                    let start = Instant::now();
                    let rust =
                        Engine::new(text("rust_bundle")?, text("rust_driver")?, text("measure")?)?;
                    let rust_ms = start.elapsed().as_secs_f64() * 1000.0;
                    engines = Some((js, rust));
                    Ok(
                        json!({"js_startup_ms":js_ms,"rust_startup_ms":rust_ms,"kernel":"native Rust","quickjs":"rquickjs 0.15.0"}),
                    )
                }
                Some("check" | "measure") => {
                    let (js, rust) = engines.as_ref().ok_or("Initialize first")?;
                    let engine = match r["engine"].as_str() {
                        Some("js") => js,
                        Some("rust") => rust,
                        _ => return Err("Unknown engine".into()),
                    };
                    if r["op"] == "measure" {
                        let budget = r["budget"].as_f64().ok_or("Missing budget")?;
                        let min = r["minimum"].as_u64().ok_or("Missing minimum")?;
                        if !(budget > 0.0 && budget.is_finite() && (1..=2000).contains(&min)) {
                            return Err("Invalid measurement settings".into());
                        }
                    }
                    engine.request(&r)
                }
                _ => Err("Unknown operation".into()),
            }
        })();
        let value = result.unwrap_or_else(|e| json!({"error":e}));
        writeln!(out, "{value}")?;
        out.flush()?;
    }
    Ok(())
}
