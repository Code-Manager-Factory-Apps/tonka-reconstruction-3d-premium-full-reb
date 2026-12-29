use serde_json::Value;
use std::{fs, path::PathBuf};
use tauri::{AppHandle, Manager};

fn store_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("profiles.json"))
}

#[tauri::command]
pub async fn load_profile_store(app: AppHandle) -> Result<Option<Value>, String> {
    let path = store_path(&app)?;
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map(Some).map_err(|e| format!("Profile store is invalid JSON: {e}")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Could not read profile store: {e}")),
    }
}

#[tauri::command]
pub async fn save_profile_store(app: AppHandle, document: Value) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(&document).map_err(|e| e.to_string())?;
    if bytes.len() > 8 * 1024 * 1024 { return Err("Profile store exceeds the 8 MiB limit".into()); }
    let path = store_path(&app)?;
    let tmp = path.with_extension(format!("tmp-{}", std::process::id()));
    fs::write(&tmp, bytes).map_err(|e| format!("Could not write profile store: {e}"))?;
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH};
        let from: Vec<u16> = tmp.as_os_str().encode_wide().chain(Some(0)).collect();
        let to: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        let result = unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) };
        if result == 0 { let _ = fs::remove_file(&tmp); return Err("Could not atomically commit profile store".into()); }
        Ok(())
    }
    #[cfg(not(windows))]
    fs::rename(&tmp, &path).map_err(|e| { let _ = fs::remove_file(&tmp); format!("Could not commit profile store: {e}") })
}
