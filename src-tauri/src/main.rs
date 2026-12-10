#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::Manager;

// If the WebView2 surface dies (blank window after hide/restore), the page stops
// repainting and stops taking keyboard focus. This nudges it back: force a repaint,
// and reload when the document is empty.
const HEALTH_JS: &str = r#"(function(){try{
  if(!document.body){ location.reload(); return; }
  var t=(document.body.innerText||'').trim();
  if(t.length<5){ location.reload(); return; }
  window.dispatchEvent(new Event('resize'));
  window.dispatchEvent(new Event('focus'));
}catch(e){ location.reload(); }})();"#;

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            if let Some(w) = app.get_window("main") {
                let _ = w.set_focus();
            }
            Ok(())
        })
        .on_window_event(|event| match event.event() {
            tauri::WindowEvent::Focused(true) => {
                let _ = event.window().eval(HEALTH_JS);
            }
            tauri::WindowEvent::Resized(_) => {
                let _ = event.window().eval(HEALTH_JS);
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("error while running Home Pro Mobile");
}
