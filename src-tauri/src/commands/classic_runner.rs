#[cfg(windows)]
use std::fs;
use tauri::AppHandle;
#[cfg(windows)]
use std::{path::{Path, PathBuf}, process::Command};
#[cfg(windows)]
use tauri::Manager;

#[cfg(windows)]
const DLL_URL: &str = "https://raw.githubusercontent.com/Quackster/TonkaReconstruction/master/patch/WING32.dll";
#[cfg(windows)]
const MAX_DLL_BYTES: usize = 16 * 1024 * 1024;

#[tauri::command]
pub async fn pick_classic_folder() -> Result<Option<String>, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let selected = rfd::AsyncFileDialog::new()
            .set_title("Choose your original Tonka Construction folder")
            .pick_folder()
            .await;
        Ok(selected.map(|file| file.path().to_string_lossy().into_owned()))
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        Ok(None)
    }
}

#[cfg(windows)]
fn copy_tree(source: &Path, destination: &Path) -> Result<(), String> {
    fs::create_dir_all(destination).map_err(|e| format!("Could not create local game folder: {e}"))?;
    for entry in fs::read_dir(source).map_err(|e| format!("Could not read the selected game folder: {e}"))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let ty = entry.file_type().map_err(|e| e.to_string())?;
        let target = destination.join(entry.file_name());
        if ty.is_symlink() { continue; }
        if ty.is_dir() { copy_tree(&entry.path(), &target)?; }
        else if ty.is_file() { fs::copy(entry.path(), target).map_err(|e| format!("Could not stage original game files: {e}"))?; }
    }
    Ok(())
}

#[cfg(windows)]
async fn fetch_patch_dll() -> Result<Vec<u8>, String> {
    let client = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::limited(5))
        .timeout(std::time::Duration::from_secs(30))
        .build().map_err(|e| format!("Could not prepare secure download: {e}"))?;
    let response = client.get(DLL_URL).send().await.map_err(|e| format!("Could not download the compatibility patch: {e}"))?;
    if !response.status().is_success() { return Err(format!("Patch download returned HTTP {}", response.status())); }
    let host = response.url().host_str().unwrap_or_default();
    let trusted_host = host == "raw.githubusercontent.com" || host == "github.com" || host.ends_with(".githubusercontent.com");
    if response.url().scheme() != "https" || !trusted_host {
        return Err("Patch download redirected to an untrusted host".into());
    }
    let data = response.bytes().await.map_err(|e| format!("Could not read compatibility patch: {e}"))?;
    if data.is_empty() || data.len() > MAX_DLL_BYTES { return Err("Downloaded compatibility patch has an invalid size".into()); }
    Ok(data.to_vec())
}

#[tauri::command]
pub async fn launch_classic_copy(app: AppHandle, selected_folder: String) -> Result<String, String> {
    #[cfg(not(windows))]
    { let _ = (app, selected_folder); return Err("The optional original 1996 copy launcher is supported on Windows only.".into()); }
    #[cfg(windows)]
    {
        let source = PathBuf::from(selected_folder);
        let exe = source.join("TONKA.EXE");
        if !exe.is_file() || !source.join("DATA").is_dir() {
            return Err("Choose your own original game folder containing TONKA.EXE and DATA/.".into());
        }
        let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
        let runtime = app_data.join("classic-copy");
        fs::create_dir_all(&runtime).map_err(|e| e.to_string())?;
        let staged = runtime.join("game");
        if staged.exists() { fs::remove_dir_all(&staged).map_err(|e| format!("Could not refresh local game copy: {e}"))?; }
        copy_tree(&source, &staged)?;
        let staged_exe = staged.join("TONKA.EXE");
        let patch = fetch_patch_dll().await?;
        fs::write(staged.join("WING32.dll"), patch).map_err(|e| format!("Could not install the downloaded patch: {e}"))?;
        // The game runs from its app-data copy: its Tonka.ini and saves resolve locally there.
        fs::create_dir_all(staged.join("saves")).map_err(|e| e.to_string())?;
        Command::new(staged_exe).current_dir(&staged).spawn().map_err(|e| format!("Could not launch TONKA.EXE: {e}"))?;
        Ok("Original copy launched. Its local Tonka.ini and saves are stored in the app data folder.".into())
    }
}
