use tauri::WebviewWindow;

#[tauri::command]
pub async fn toggle_fullscreen(window: WebviewWindow) -> Result<bool, String> {
    #[cfg(desktop)]
    {
        let next = !window.is_fullscreen().map_err(|e| e.to_string())?;
        window.set_fullscreen(next).map_err(|e| e.to_string())?;
        Ok(next)
    }
    #[cfg(mobile)]
    {
        let _ = window;
        Ok(false)
    }
}
