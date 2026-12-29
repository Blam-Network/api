/**
 * Halo 2 for Xbox, build 02.09.27.09809 (the last title update): the structs it uploads to the LSP.
 *
 * These are not BLF files as the later titles send. Each upload is one little-endian C struct whose
 * sections open and close with four-character signatures. The schemas mirror the game's own
 * declarations in `game/game_lsp_statistics.h`, `game/game_results.h` and
 * `networking/tools/network_web_events.cpp`, field for field. Another build needs its own file.
 */
import { c } from '@craftycodie/cstruct';

const k_maximum_players = 16;
const k_maximum_teams = 16;
const k_maximum_machines = 16;
const k_number_of_controllers = 4;
const k_language_count = 9;
const k_hopper_maximum_name_length = 16;
const k_game_variant_name_length = 32;
const k_maximum_player_profile_name_length = 32;
const k_player_profile_gamertag_length = 16;
const k_campaign_difficulty_levels_count = 4;

const k_lsp_maximum_statistic_count = 64;
const k_lsp_maximum_medal_count = 48;
const k_lsp_maximum_tracked_damage_count = 64;
const k_lsp_maximum_damage_statistic_count = 16;
const k_game_results_player_vs_player_statistic_count = 2;
const k_maximum_game_results_events = 1000;
const k_game_results_bandwidth_event_type_count = 5;

export const k_lsp_game_results_version = 6;
export const k_lsp_campaign_level_complete_results_version = 1;

const k_network_web_event_payload_size = 0x208;
const k_network_web_event_payload_local_cheater_detected_context_maximum_length = 400;
const k_network_web_event_display_name_length = 32;
const XONLINE_GAMERTAG_SIZE = 16;

/** A four-character signature as the game's compiler builds it: first character in the high byte. */
const tag = (text: string) =>
    ((text.charCodeAt(0) << 24) | (text.charCodeAt(1) << 16) | (text.charCodeAt(2) << 8) | text.charCodeAt(3)) >>> 0;

const tag_to_string = (value: number) =>
    String.fromCharCode((value >>> 24) & 0xFF, (value >>> 16) & 0xFF, (value >>> 8) & 0xFF, value & 0xFF);

/** A section's opening or closing signature; reading anything else fails. */
const signature = (text: string) => c.MagicNumber(tag(text), c.u32());

/** `s_integer_statistic`: fifteen bits of value and one unused. */
const s_integer_statistic = c
    .bits([['value', 15], ['unused', 1]], c.u16())
    .transform((statistic) => statistic.value, (value) => ({ value, unused: 0 }));

/** `s_xuid`, which is also what an online player's `s_player_identifier` holds. */
export const s_xuid = c.struct({
    userid: c.u64(),
    user_flags: c.u32(),
});
export type s_xuid = c.infer<typeof s_xuid>;

const s_clan_identifier = c.bytes(12);
const s_machine_identifier = c.bytes(6);
const s_transport_secure_nonce = c.bytes(8);

export const s_lsp_universal_variant = c.struct({
    signature: signature('buvr'),
    round_setting: c.i32(),
    score_to_win_round: c.i32(),
    round_time_limit: c.i32(),
    maximum_players: c.i32(),
    respawn_time: c.i32(),
    weapon_set: c.i8(),
    starting_equipment_primary: c.i8(),
    starting_equipment_secondary: c.i8(),
    end_signature: signature('euvr'),
});

export const s_lsp_game_variant = c.struct({
    signature: signature('bgvr'),
    name: c.wstring(k_game_variant_name_length),
    game_engine_index: c.i32(),
    universal_variant: s_lsp_universal_variant,
    end_signature: signature('egvr'),
});

export const s_lsp_player_appearance = c.struct({
    signature: signature('bpap'),
    colors: c.i8().array(4),
    character_type: c.i8(),
    foreground_emblem_index: c.u8(),
    background_emblem_index: c.u8(),
    emblem_flags: c.u8(),
    end_signature: signature('epap'),
});

export const s_lsp_player_configuration = c.struct({
    signature: signature('bpcn'),
    name: c.wstring(k_maximum_player_profile_name_length),
    appearance: s_lsp_player_appearance,
    clan_name: c.wstring(16),
    clan_identifier: s_clan_identifier,
    team_index: c.u8(),
    handicap_level: c.u8(),
    displayed_skill: c.u8(),
    overall_skill: c.u8(),
    is_griefer: c.i8(),
    /** `e_bungienet_user` */
    bungienet_user_role: c.u8(),
    hopper: c.i32(),
    hopper_adjusted_skill_level: c.i16(),
    hopper_skill_level: c.i16(),
    hopper_experience: c.i32(),
    end_signature: signature('epcn'),
});

export const s_lsp_game_results_player_data = c.struct({
    signature: signature('bgpd'),
    exists: c.bool(),
    machine_index: c.i8(),
    identifier: s_xuid,
    configuration: s_lsp_player_configuration,
    standing: c.i8(),
    unknownA1: c.i8(),
    score: c.i16(),
    end_signature: signature('egpd'),
});

export const s_lsp_game_results_team_data = c.struct({
    exists: c.bool(),
    standing: c.i8(),
    score: c.i16(),
    clan_skill_level: c.i16(),
    clan_experience: c.i32(),
    clan_identifier: s_clan_identifier,
});

/**
 * The game writes its count of tracked damage types (45) as `statistic_count` and copies that many
 * values over the sixteen slots and beyond. Only the first seven, `e_game_results_damage_statistic`,
 * belong to this damage type; the rest is whatever followed it in the game's memory.
 */
export const s_lsp_game_results_damage_statistics = c.struct({
    valid: c.bool(),
    statistic_count: c.i32(),
    statistics: s_integer_statistic.array(k_lsp_maximum_damage_statistic_count),
});

export const s_lsp_game_results_player_statistics = c.struct({
    signature: signature('bpst'),
    statistic_count: c.i32(),
    /** By `e_game_results_statistic`. */
    statistics: s_integer_statistic.array(k_lsp_maximum_statistic_count),
    medal_count: c.i32(),
    /** By `e_game_results_medal`. */
    medals: s_integer_statistic.array(k_lsp_maximum_medal_count),
    damage_count: c.i32(),
    /** By `e_game_results_tracked_damage_type`. */
    damage: s_lsp_game_results_damage_statistics.array(k_lsp_maximum_tracked_damage_count),
    end_signature: signature('epst'),
});

export const s_lsp_game_results_player_vs_player_statistics = c.struct({
    statistic_count: c.i32(),
    /** Kills, then deaths. */
    statistics: s_integer_statistic.array(k_game_results_player_vs_player_statistic_count),
});

export const s_lsp_game_results_team_statistics = c.struct({
    statistic_count: c.i32(),
    statistics: s_integer_statistic.array(k_lsp_maximum_statistic_count),
});

export const s_lsp_game_results_statistics = c.struct({
    signature: signature('bsta'),
    player: s_lsp_game_results_player_statistics.array(k_maximum_players),
    player_vs_player: s_lsp_game_results_player_vs_player_statistics.array(k_maximum_players).array(k_maximum_players),
    team: s_lsp_game_results_team_statistics.array(k_maximum_teams),
    end_signature: signature('esta'),
});

// The event types come from game_results.h, which is not packed: they keep the compiler's alignment
// inside the packed upload.
const real_point3d = c.struct({ x: c.f32(), y: c.f32(), z: c.f32() }, { align: true });

const s_game_results_data_kill = c.struct({
    killer_position: real_point3d,
    dead_position: real_point3d,
    kill_type: c.i32(),
}, { align: true });

const s_game_results_data_score = c.struct({
    position: real_point3d,
    weapon_index: c.i32(),
    type: c.i32(),
}, { align: true });

const s_game_results_data_carry = c.struct({
    position: real_point3d,
    weapon_index: c.i32(),
    type: c.i32(),
}, { align: true });

export const s_game_results_event = c.struct({
    /** `e_game_results_event_type`, which says how to read `data`. */
    type: c.i8(),
    player_references: c.i8().array(2),
    data: c.union({
        kill: s_game_results_data_kill,
        score: s_game_results_data_score,
        carry: s_game_results_data_carry,
    }),
    time: c.u32(),
}, { align: true });

export const s_lsp_game_results_events = c.struct({
    signature: signature('beve'),
    events: s_game_results_event.array(k_maximum_game_results_events),
    end_signature: signature('eeve'),
});

export const s_lsp_controller_settings = c.struct({
    signature: signature('bcon'),
    flags: c.u32(),
    button_preset: c.u8(),
    joystick_preset: c.u8(),
    look_sensitivity: c.u8(),
    end_signature: signature('econ'),
});

export const s_lsp_game_results_machine_data = c.struct({
    signature: signature('bmac'),
    identifier: s_machine_identifier,
    exists: c.bool(),
    connected_to_host: c.bool(),
    host: c.bool(),
    initial_host: c.bool(),
    voluntary_quit: c.bool(),
    end_signature: signature('emac'),
});

export const s_lsp_game_results_machine_bandwidth_event_counters = c.struct({
    signature: signature('bmac'),
    counters: c.i16().array(k_game_results_bandwidth_event_type_count),
    end_signature: signature('emac'),
});

/** A multiplayer post-game carnage report (`application/x-halo2pcr`). */
export const s_lsp_game_results = c.struct({
    signature: signature('bgrs'),
    version: c.i16().assert((version) => version === k_lsp_game_results_version, 'unsupported game results version'),
    unknown6: c.u16(),
    build_number: c.i32(),
    hopper_identifier: c.i32(),
    /** One name for each of the game's nine languages, English first. */
    hopper_name: c.wstring(k_hopper_maximum_name_length).array(k_language_count),
    hopper_ranked: c.bool(),
    hopper_team_based: c.bool(),
    hopper_clan_based: c.bool(),
    pad133: c.pad(1),
    game_instance: c.u64(),
    game_variant: s_lsp_game_variant,
    map_id: c.i32(),
    scenario_path: c.string(260, 'latin1'),
    started: c.bool(),
    /** Seconds since 1970 by the host console's clock. */
    start_time: c.u32(),
    finished: c.bool(),
    finish_time: c.u32(),
    migrated_to_group: c.bool(),
    migrated_solo: c.bool(),
    simulation_aborted: c.bool(),
    players: s_lsp_game_results_player_data.array(k_maximum_players),
    teams: s_lsp_game_results_team_data.array(k_maximum_teams),
    statistics: s_lsp_game_results_statistics,
    events: s_lsp_game_results_events,
    /** The uploading console's four controllers, not the game's players. */
    controller_settings: s_lsp_controller_settings.array(k_number_of_controllers),
    machines: s_lsp_game_results_machine_data.array(k_maximum_machines),
    end_signature: signature('egrs'),
    bandwidth_event_counters_signature: signature('bgrs'),
    machine_bandwidth_event_counters: s_lsp_game_results_machine_bandwidth_event_counters.array(k_maximum_machines),
    bandwidth_event_counters_end_signature: signature('egrs'),
    machine_ids_signature: signature('bgrs'),
    machine_ids: c.u64().array(k_maximum_machines),
    machine_ids_end_signature: signature('egrs'),
    player_squad_nonces_signature: signature('bgrs'),
    player_squad_nonces: s_transport_secure_nonce.array(k_maximum_players),
    player_squad_nonces_end_signature: signature('egrs'),
});

export const s_lsp_player_profile = c.struct({
    signature: signature('bppr'),
    name: c.wstring(k_maximum_player_profile_name_length),
    last_used_gamertag: c.string(k_player_profile_gamertag_length, 'latin1'),
    /** The last level finished on each difficulty, easiest first, as a map ID. */
    completed_solo_levels: c.i32().array(k_campaign_difficulty_levels_count),
    controller_settings: s_lsp_controller_settings,
    appearance: s_lsp_player_appearance,
    end_signature: signature('eppr'),
});

/** A campaign level completion (`application/x-halo2campaign`). */
export const s_lsp_campaign_level_complete_results = c.struct({
    signature: signature('bclc'),
    version: c.i32().assert(
        (version) => version === k_lsp_campaign_level_complete_results_version, 'unsupported campaign results version'),
    build_number: c.i32(),
    campaign_id: c.i32(),
    map_id: c.i32(),
    scenario_path: c.string(260, 'latin1'),
    campaign_difficulty: c.i16(),
    campaign_is_cooperative: c.bool(),
    /** One per controller; a controller with no profile signed in is all zeroes. */
    player_profiles: s_lsp_player_profile.array(k_number_of_controllers),
    end_signature: signature('eclc'),
});

// network_web_events.cpp declares its types under #pragma pack(4).
const s_network_web_event_local_player = c.struct({
    xuid: s_xuid,
    gamertag: c.string(XONLINE_GAMERTAG_SIZE, 'latin1'),
}, { pack: 4 });

/** What a console sends about itself ('lch2'). Unused player slots are zeroes. */
export const s_network_web_event_local_payload = c.struct({
    local_players: s_network_web_event_local_player.array(k_number_of_controllers),
    context: c.bytes(k_network_web_event_payload_local_cheater_detected_context_maximum_length),
    machine_id: c.u64(),
}, { pack: 4 });

/** What a console sends about another player ('rch2'). */
export const s_network_web_event_remote_payload = c.struct({
    game_instance: c.u64(),
    cheating_player_xuid: s_xuid,
    cheating_player_display_name: c.wstring(k_network_web_event_display_name_length),
    local_players: s_network_web_event_local_player.array(k_number_of_controllers),
    machine_id: c.u64(),
}, { pack: 4 });

/** A cheater report (`application/x-halo2event`). */
export const s_network_web_event = c.struct({
    header: signature('bnwe'),
    version: c.u16(),
    payload_version: c.u16(),
    build_number: c.u32(),
    /** Four characters: 'lch2' or 'rch2'. */
    event_type: c.u32().transform(tag_to_string, tag),
    payload: c.bytes(k_network_web_event_payload_size),
    footer: signature('enwe'),
}, { pack: 4 });
