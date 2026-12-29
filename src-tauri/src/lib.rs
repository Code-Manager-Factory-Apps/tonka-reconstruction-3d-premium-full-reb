mod commands;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::certificates::save_certificate_png,
            commands::certificates::open_certificate_folder,
            commands::window::toggle_fullscreen,
            commands::store::load_profile_store,
            commands::store::save_profile_store,
            commands::classic_runner::pick_classic_folder,
            commands::classic_runner::launch_classic_copy
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tonka Reconstruction 3D");
}
