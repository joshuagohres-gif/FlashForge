mod boards;
mod builtin_cam;
mod builtin_slicer;
mod cad;
mod circuits;
mod claude_bridge;
mod cnc;
mod flasher;
pub mod fpga_build;
mod geo;
mod inventory;
mod modules;
mod pcb;
mod pcb_bridge;
mod printing;
mod serial;
mod sourcing;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .manage(claude_bridge::BridgeState::default())
        .manage(pcb_bridge::PcbBridgeState::default())
        .invoke_handler(tauri::generate_handler![
            serial::list_ports,
            serial::port_info,
            flasher::detect_tools,
            flasher::flash_firmware,
            flasher::find_firmware,
            boards::detect_board,
            boards::list_all_boards,
            modules::list_modules,
            circuits::read_project_spec,
            circuits::write_project_spec,
            claude_bridge::send_message,
            claude_bridge::set_model,
            claude_bridge::get_model,
            claude_bridge::set_working_dir,
            claude_bridge::get_working_dir,
            claude_bridge::clear_conversation,
            cad::generate_cad,
            cad::generate_cad_from_spec,
            cad::save_cad_project,
            cad::load_cad_project,
            cad::list_cad_models,
            cad::read_cad_spec,
            cad::write_cad_spec,
            cad::generate_cad_from_geo,
            geo::fetch_building_geo,
            sourcing::source_components,
            fpga_build::detect_fpga_tools,
            fpga_build::build_fpga,
            fpga_build::flash_fpga,
            fpga_build::find_hdl_files,
            fpga_build::generate_constraints,
            printing::detect_slicers,
            printing::slice_model,
            printing::bambu_upload,
            printing::bambu_print,
            printing::bambu_status,
            printing::bambu_control,
            printing::parse_gcode_estimates,
            printing::read_gcode_file,
            printing::save_print_profile,
            printing::load_print_profiles,
            printing::save_stl_to_temp,
            printing::bambu_ams_filament_setting,
            builtin_slicer::builtin_slice_model,
            builtin_cam::builtin_generate_toolpath,
            cnc::discover_cnc,
            cnc::cnc_status,
            cnc::cnc_send_command,
            cnc::cnc_run_file,
            cnc::cnc_upload_file,
            cnc::detect_cam_tools,
            cnc::generate_toolpath,
            pcb::read_pcb_spec,
            pcb::write_pcb_spec,
            pcb::scan_pcb_projects,
            pcb::import_circuit_spec,
            pcb::check_kicad_available,
            pcb::check_freerouting_available_cmd,
            pcb::export_gerbers,
            pcb::export_bom_csv,
            pcb::run_software_drc,
            pcb::run_kicad_drc,
            pcb::generate_kicad_pcb,
            pcb::build_spice_components,
            pcb::generate_spice_netlist,
            pcb::check_ngspice_available,
            pcb::run_spice_simulation,
            pcb::auto_place_components,
            pcb::save_schematic_layout,
            pcb::load_schematic_layout,
            pcb_bridge::send_pcb_message,
            pcb_bridge::clear_pcb_conversation,
            pcb_bridge::set_pcb_model,
            pcb_bridge::get_pcb_model,
            pcb_bridge::set_pcb_working_dir,
            pcb_bridge::get_pcb_working_dir,
            inventory::load_inventory,
            inventory::save_inventory,
            inventory::load_inventory_settings,
            inventory::save_inventory_settings,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
