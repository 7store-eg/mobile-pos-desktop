#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::Manager;

// If the WebView2 surface dies (blank window after hide/restore) the page stops
// repainting and stops taking keyboard focus. Try a repaint, then one reload,
// then show a readable error panel with a reload button instead of an empty window.
const HEALTH_JS: &str = r#"(function(){try{
  var body=document.body;
  var t=(body&&body.innerText||'').trim();
  if(t.length>=5){
    try{ sessionStorage.removeItem('pos.healthReloads'); }catch(e){}
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new Event('focus'));
    return;
  }
  var n=0;
  try{ n=Number(sessionStorage.getItem('pos.healthReloads')||'0'); }catch(e){}
  if(n<2){
    try{ sessionStorage.setItem('pos.healthReloads', String(n+1)); }catch(e){}
    location.reload();
    return;
  }
  var d=document.createElement('div');
  d.setAttribute('dir','rtl');
  d.style.cssText='position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:#0b1220;color:#e5e7eb;font-family:system-ui,Segoe UI,Arial;padding:24px;text-align:center';
  d.innerHTML='<div><div style="font-size:20px;font-weight:700;margin-bottom:8px">الشاشة ما فتحتش</div>'+
    '<div style="font-size:14px;opacity:.8;max-width:420px;margin:0 auto 16px">حصلت مشكلة في تحميل شاشة التطبيق. اضغط الزر تحت، ولو تكررت اقفل البرنامج وافتحه تاني.</div>'+
    '<button onclick="location.reload()" style="font-size:16px;padding:10px 22px;border-radius:10px;border:0;background:#2563eb;color:#fff;cursor:pointer">إعادة التحميل</button></div>';
  body.appendChild(d);
}catch(e){}})();"#;

fn nudge(window: &tauri::Window) {
    if let Some(wv) = window.app_handle().get_webview_window("main") {
        let _ = wv.eval(HEALTH_JS);
    }
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.set_focus();
            }
            Ok(())
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::Focused(true) => nudge(window),
            tauri::WindowEvent::Resized(_) => nudge(window),
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("error while running Home Pro Mobile");
}
