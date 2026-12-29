#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::process::Command;
use std::{fs, path::PathBuf};
use tauri::{AppHandle, Manager};

fn certificate_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let documents = app.path().document_dir().map_err(|e| format!("Documents folder is unavailable: {e}"))?;
    let dir = documents.join("TonkaReconstruction3D").join("Certificates");
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create certificate folder: {e}"))?;
    Ok(dir)
}

fn safe_stem(input: &str) -> String {
    let normalized: String = input.chars().take(80).map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' }).collect();
    let trimmed = normalized.trim_matches('-');
    if trimmed.is_empty() { "certificate".into() } else { trimmed.into() }
}

#[tauri::command]
pub async fn save_certificate_png(app: AppHandle, file_name: String, png_base64: String) -> Result<String, String> {
    let encoded = png_base64.strip_prefix("data:image/png;base64,").unwrap_or(&png_base64);
    if encoded.len() > 28 * 1024 * 1024 { return Err("Certificate image is too large".into()); }
    let bytes = base64::Engine::decode(&base64::engine::general_purpose::STANDARD, encoded)
        .map_err(|_| "Certificate data is not valid base64".to_string())?;
    if bytes.len() < 8 || bytes.len() > 20 * 1024 * 1024 || !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("Certificate must be a non-empty PNG image".into());
    }
    let mut decoder = png::Decoder::new(std::io::Cursor::new(&bytes));
    decoder.set_limits(png::Limits { bytes: 64 * 1024 * 1024 });
    let mut reader = decoder.read_info().map_err(|_| "Certificate PNG could not be decoded".to_string())?;
    let info = reader.info();
    if info.width == 0 || info.height == 0 || info.width > 8192 || info.height > 8192 {
        return Err("Certificate PNG dimensions are invalid".into());
    }
    let mut decoded = vec![0; reader.output_buffer_size()];
    reader.next_frame(&mut decoded).map_err(|_| "Certificate PNG data is incomplete or invalid".to_string())?;
    let name = format!("{}.png", safe_stem(file_name.trim_end_matches(".png")));
    let path = certificate_dir(&app)?.join(name);
    fs::write(&path, bytes).map_err(|e| format!("Could not save certificate: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn open_certificate_folder(app: AppHandle) -> Result<(), String> {
    let dir = certificate_dir(&app)?;
    #[cfg(target_os = "windows")]
    let result = Command::new("explorer.exe").arg(&dir).spawn();
    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg(&dir).spawn();
    #[cfg(all(unix, not(target_os = "macos"), not(target_os = "android"), not(target_os = "ios")))]
    let result = Command::new("xdg-open").arg(&dir).spawn();
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = dir;
        return Err("Opening the certificate folder is only supported on desktop.".into());
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    result.map(|_| ()).map_err(|e| format!("Could not open certificate folder: {e}"))
}
