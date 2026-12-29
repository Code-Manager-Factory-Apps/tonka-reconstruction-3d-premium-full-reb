# Reconstruction notes

Research source: `reference/TonkaReconstruction` (read-only; no upstream assets are used by the app).

- The original's 640×480 logical resolution → responsive, fluid web layout with viewport-sized play areas and mobile card grids.
- The original navigates with mouse clicks and Esc backs out → every job, tool, profile, reset, certificate, and back route is clickable; Escape returns to the previous screen.
- The original uses module backgrounds with positioned overlays → each new job scene has a layered diorama background, machine, task object, and live counter.
- Original module metadata contains per-overlay navigation module identifiers → six clickable job cards route directly to their own game state.
- PATH data stores waypoint pairs and splits segments with sentinel -6 → vehicle progression is represented by bounded, discrete task/checkpoint state; snow clearing advances only through three checkpoints.
- CONT data stores animation frame indices → repair, road, crane and mine actions advance explicit phases and update task feedback.
- The original uses palette index 0x0F for transparent pixels → new web illustrations use transparent CSS/emoji foreground objects over original CSS scenery.
- The original outputs 22050 Hz mono through waveOut → the remake creates brief procedural WebAudio tones only after user interaction, with a working sound toggle.
- The patch maps WinG calls to GDI and hooks INI lookup paths → the About screen explains those two compatibility changes in plain English and links the public repo.
- The toolkit documents activity/sound trigger points and certificate flow → successful full job conditions save one certificate per site and open a downloadable PNG certificate.
- The original uses 256-color palette presentation → the remake uses a compact warm/teal palette, soft shadows, and chunky original CSS diorama geometry.
