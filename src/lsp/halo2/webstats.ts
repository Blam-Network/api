/**
 * The three things Halo 2 (Xbox, 02.09.27.09809) posts to `/upload_server/stats.ashx`.
 *
 * Unlike the later titles these are not BLF files: each is one little-endian, byte-packed C struct
 * whose sections open and close with four-character signatures. The layouts follow
 * `game/game_lsp_statistics.h` and `networking/tools/network_web_events.cpp`.
 */

const k_maximum_players = 16;
const k_maximum_teams = 16;
const k_maximum_machines = 16;
const k_number_of_controllers = 4;
const k_language_count = 9;
const k_hopper_maximum_name_length = 16;
const k_game_variant_name_length = 32;
const k_maximum_player_profile_name_length = 32;
const k_player_profile_gamertag_length = 16;
const k_clan_name_length = 16;
const k_campaign_difficulty_levels_count = 4;
const k_scenario_path_length = 260;

const k_lsp_maximum_statistic_count = 64;
const k_lsp_maximum_medal_count = 48;
const k_lsp_maximum_tracked_damage_count = 64;
const k_lsp_maximum_damage_statistic_count = 16;
const k_game_results_damage_statistic_count = 7;
const k_game_results_player_vs_player_statistic_count = 2;
const k_maximum_game_results_events = 1000;
const k_game_results_event_size = 36;
const k_game_results_bandwidth_event_type_count = 5;

export const k_lsp_game_results_version = 6;
export const k_lsp_game_results_size = 0x152F4;
export const k_lsp_campaign_level_complete_results_version = 1;
export const k_lsp_campaign_level_complete_results_size = 827;

const k_network_web_event_size = 0x21C;
const k_network_web_event_payload_size = 0x208;
const k_network_web_event_local_cheater_context_length = 400;
const k_network_web_event_display_name_length = 32;
const k_gamertag_size = 16;

/** The low bits of an original Xbox XUID's flags number the guests signed in under an account. */
const XONLINE_USER_GUEST_MASK = 0x00000003;

/** A four-character signature as the game's compiler builds it: first character in the high byte. */
const tag = (text: string) =>
    ((text.charCodeAt(0) << 24) | (text.charCodeAt(1) << 16) | (text.charCodeAt(2) << 8) | text.charCodeAt(3)) >>> 0;

const tagToString = (value: number) =>
    String.fromCharCode((value >>> 24) & 0xFF, (value >>> 16) & 0xFF, (value >>> 8) & 0xFF, value & 0xFF);

class c_reader {
    public offset = 0;
    private readonly view: DataView;
    private static readonly utf16 = new TextDecoder('utf-16le');
    private static readonly latin1 = new TextDecoder('latin1');

    constructor(private readonly buffer: Uint8Array) {
        this.view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    }

    private advance(size: number) {
        const start = this.offset;
        if (start + size > this.buffer.byteLength) {
            throw new RangeError(`read of ${size} bytes at ${start} runs past the end`);
        }
        this.offset += size;
        return start;
    }

    skip(size: number) { this.advance(size); }
    u8() { return this.view.getUint8(this.advance(1)); }
    i8() { return this.view.getInt8(this.advance(1)); }
    bool() { return this.u8() !== 0; }
    u16() { return this.view.getUint16(this.advance(2), true); }
    i16() { return this.view.getInt16(this.advance(2), true); }
    u32() { return this.view.getUint32(this.advance(4), true); }
    i32() { return this.view.getInt32(this.advance(4), true); }
    u64() { return this.view.getBigUint64(this.advance(8), true); }
    f32() { return this.view.getFloat32(this.advance(4), true); }

    /** A copy of the next `size` bytes. (A Node `Buffer`'s own `slice` would share the upload's memory.) */
    bytes(size: number) {
        const start = this.advance(size);
        return new Uint8Array(this.buffer.subarray(start, start + size));
    }

    array<T>(count: number, read: (index: number) => T): T[] {
        const items: T[] = [];
        for (let index = 0; index < count; index++) {
            items.push(read(index));
        }
        return items;
    }

    /** A fixed-length `wchar_t` field, up to its terminator. */
    wstring(characters: number) {
        const start = this.advance(characters * 2);
        let length = 0;
        while (length < characters && this.view.getUint16(start + length * 2, true) !== 0) {
            length++;
        }
        return c_reader.utf16.decode(this.buffer.subarray(start, start + length * 2));
    }

    /** A fixed-length `char` field, up to its terminator. */
    string(size: number) {
        const start = this.advance(size);
        let length = 0;
        while (length < size && this.buffer[start + length] !== 0) {
            length++;
        }
        return c_reader.latin1.decode(this.buffer.subarray(start, start + length));
    }

    signature(expected: string) {
        const at = this.offset;
        const found = this.u32();
        if (found !== tag(expected)) {
            throw new Error(`expected '${expected}' at ${at}, found 0x${found.toString(16)}`);
        }
    }

    expect_offset(expected: number) {
        if (this.offset !== expected) {
            throw new Error(`layout error: at ${this.offset}, expected ${expected}`);
        }
    }
}

/** `s_integer_statistic`: fifteen bits of value and one unused. */
const read_statistic = (reader: c_reader) => reader.u16() & 0x7FFF;

/** A count the file states for an array of fixed capacity. */
const clamp_count = (count: number, maximum: number) => Math.max(0, Math.min(count, maximum));

/** `s_xuid`, which is also what an online player's `s_player_identifier` holds. */
function read_xuid(reader: c_reader) {
    const raw = reader.bytes(12);
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const user_flags = view.getUint32(8, true);
    return {
        raw,
        xuid: view.getBigUint64(0, true),
        user_flags,
        is_guest: (user_flags & XONLINE_USER_GUEST_MASK) !== 0,
    };
}

function read_player_appearance(reader: c_reader) {
    reader.signature('bpap');
    const appearance = {
        change_colors: reader.array(4, () => reader.i8()),
        character_type: reader.i8(),
        foreground_emblem_index: reader.u8(),
        background_emblem_index: reader.u8(),
        emblem_flags: reader.u8(),
    };
    reader.signature('epap');
    return appearance;
}

function read_controller_settings(reader: c_reader) {
    reader.signature('bcon');
    const settings = {
        flags: reader.u32(),
        button_preset: reader.u8(),
        joystick_preset: reader.u8(),
        look_sensitivity: reader.u8(),
    };
    reader.signature('econ');
    return settings;
}

function read_player_configuration(reader: c_reader) {
    reader.signature('bpcn');
    const configuration = {
        name: reader.wstring(k_maximum_player_profile_name_length),
        appearance: read_player_appearance(reader),
        clan_name: reader.wstring(k_clan_name_length),
        clan_identifier: reader.bytes(12),
        team_index: reader.u8(),
        handicap_level: reader.u8(),
        displayed_skill: reader.u8(),
        overall_skill: reader.u8(),
        is_griefer: reader.i8() !== 0,
        bungienet_user_role: reader.u8(),
        hopper: reader.i32(),
        hopper_adjusted_skill_level: reader.i16(),
        hopper_skill_level: reader.i16(),
        hopper_experience: reader.i32(),
    };
    reader.signature('epcn');
    return configuration;
}

function read_player_data(reader: c_reader) {
    reader.signature('bgpd');
    const player = {
        exists: reader.bool(),
        machine_index: reader.i8(),
        identifier: read_xuid(reader),
        configuration: read_player_configuration(reader),
        standing: reader.i8(),
        unknownA1: reader.i8(),
        score: reader.i16(),
    };
    reader.signature('egpd');
    return player;
}

function read_team_data(reader: c_reader) {
    return {
        exists: reader.bool(),
        standing: reader.i8(),
        score: reader.i16(),
        clan_skill_level: reader.i16(),
        clan_experience: reader.i32(),
        clan_identifier: reader.bytes(12),
    };
}

function read_damage_statistics(reader: c_reader) {
    const valid = reader.bool();
    // The game writes its count of tracked damage types here and copies that many values over the
    // slots that follow, so only the statistics the source held for this damage type mean anything.
    reader.skip(4);
    const statistics = reader.array(k_lsp_maximum_damage_statistic_count, () => read_statistic(reader));
    return { valid, statistics: statistics.slice(0, k_game_results_damage_statistic_count) };
}

function read_player_statistics(reader: c_reader) {
    reader.signature('bpst');
    const statistic_count = clamp_count(reader.i32(), k_lsp_maximum_statistic_count);
    const statistics = reader.array(k_lsp_maximum_statistic_count, () => read_statistic(reader));
    const medal_count = clamp_count(reader.i32(), k_lsp_maximum_medal_count);
    const medals = reader.array(k_lsp_maximum_medal_count, () => read_statistic(reader));
    const damage_count = clamp_count(reader.i32(), k_lsp_maximum_tracked_damage_count);
    const damage = reader.array(k_lsp_maximum_tracked_damage_count, () => read_damage_statistics(reader));
    reader.signature('epst');
    return {
        statistics: statistics.slice(0, statistic_count),
        medals: medals.slice(0, medal_count),
        damage: damage.slice(0, damage_count),
    };
}

function read_statistics(reader: c_reader) {
    reader.signature('bsta');
    const player = reader.array(k_maximum_players, () => read_player_statistics(reader));
    const player_vs_player = reader.array(k_maximum_players, () =>
        reader.array(k_maximum_players, () => {
            reader.skip(4);
            const [kills, deaths] = reader.array(k_game_results_player_vs_player_statistic_count, () => read_statistic(reader));
            return { kills, deaths };
        }));
    const team = reader.array(k_maximum_teams, () => {
        const statistic_count = clamp_count(reader.i32(), k_lsp_maximum_statistic_count);
        return reader.array(k_lsp_maximum_statistic_count, () => read_statistic(reader)).slice(0, statistic_count);
    });
    reader.signature('esta');
    return { player, player_vs_player, team };
}

const read_point = (reader: c_reader) => ({ x: reader.f32(), y: reader.f32(), z: reader.f32() });

/** `s_game_results_event`, which keeps the compiler's own alignment inside the packed upload. */
function read_event(reader: c_reader) {
    const start = reader.offset;
    const type = reader.i8();
    const player_references = [reader.i8(), reader.i8()];
    reader.skip(1);
    // The union holds a kill (two positions and a type) or a carry or score (a position, a weapon
    // and a type). Both readings are kept; `type` says which one applies.
    const position = read_point(reader);
    const second = reader.offset;
    const dead_position = read_point(reader);
    const kill_type = reader.i32();
    reader.offset = second;
    const weapon_index = reader.i32();
    const data_type = reader.i32();
    reader.offset = start + k_game_results_event_size - 4;
    const time = reader.u32();
    return {
        type,
        player_references,
        time,
        kill: { killer_position: position, dead_position, kill_type },
        carry_or_score: { position, weapon_index, type: data_type },
    };
}

function read_machine_data(reader: c_reader) {
    reader.signature('bmac');
    const machine = {
        identifier: reader.bytes(6),
        exists: reader.bool(),
        connected_to_host: reader.bool(),
        host: reader.bool(),
        initial_host: reader.bool(),
        voluntary_quit: reader.bool(),
    };
    reader.signature('emac');
    return machine;
}

function parse_game_results(buffer: Uint8Array) {
    if (buffer.byteLength < k_lsp_game_results_size) {
        throw new Error(`game results are ${buffer.byteLength} bytes, expected ${k_lsp_game_results_size}`);
    }
    const reader = new c_reader(buffer);

    reader.signature('bgrs');
    const version = reader.i16();
    if (version !== k_lsp_game_results_version) {
        throw new Error(`unsupported game results version ${version}`);
    }
    reader.skip(2);
    const build_number = reader.i32();
    const hopper_identifier = reader.i32();
    const hopper_names = reader.array(k_language_count, () => reader.wstring(k_hopper_maximum_name_length));
    const hopper_ranked = reader.bool();
    const hopper_team_based = reader.bool();
    const hopper_clan_based = reader.bool();
    reader.skip(1);
    const game_instance = reader.u64();

    reader.signature('bgvr');
    const game_variant_name = reader.wstring(k_game_variant_name_length);
    const game_engine_index = reader.i32();
    reader.signature('buvr');
    const game_variant = {
        name: game_variant_name,
        game_engine_index,
        round_setting: reader.i32(),
        score_to_win_round: reader.i32(),
        round_time_limit: reader.i32(),
        maximum_players: reader.i32(),
        respawn_time: reader.i32(),
        weapon_set: reader.i8(),
        starting_equipment_primary: reader.i8(),
        starting_equipment_secondary: reader.i8(),
    };
    reader.signature('euvr');
    reader.signature('egvr');

    const map_id = reader.i32();
    const scenario_path = reader.string(k_scenario_path_length);
    const started = reader.bool();
    const start_time = reader.u32();
    const finished = reader.bool();
    const finish_time = reader.u32();
    const migrated_to_group = reader.bool();
    const migrated_solo = reader.bool();
    const simulation_aborted = reader.bool();

    const players = reader.array(k_maximum_players, () => read_player_data(reader));
    const teams = reader.array(k_maximum_teams, () => read_team_data(reader));
    const statistics = read_statistics(reader);

    reader.signature('beve');
    const events = reader.array(k_maximum_game_results_events, () => read_event(reader));
    reader.signature('eeve');

    const controller_settings = reader.array(k_number_of_controllers, () => read_controller_settings(reader));
    const machines = reader.array(k_maximum_machines, () => read_machine_data(reader));
    reader.expect_offset(0x150B8);
    reader.signature('egrs');

    reader.signature('bgrs');
    const machine_bandwidth_event_counters = reader.array(k_maximum_machines, () => {
        reader.signature('bmac');
        const counters = reader.array(k_game_results_bandwidth_event_type_count, () => reader.i16());
        reader.signature('emac');
        return counters;
    });
    reader.signature('egrs');

    reader.signature('bgrs');
    const machine_ids = reader.array(k_maximum_machines, () => reader.u64());
    reader.signature('egrs');

    reader.signature('bgrs');
    const player_squad_nonces = reader.array(k_maximum_players, () => reader.bytes(8));
    reader.signature('egrs');
    reader.expect_offset(k_lsp_game_results_size);

    return {
        version,
        build_number,
        hopper_identifier,
        /** One name for each of the game's nine languages, English first. */
        hopper_names,
        hopper_ranked,
        hopper_team_based,
        hopper_clan_based,
        game_instance,
        game_variant,
        map_id,
        scenario_path,
        started,
        /** Seconds since 1970 by the host console's clock. */
        start_time,
        finished,
        finish_time,
        migrated_to_group,
        migrated_solo,
        simulation_aborted,
        players,
        teams,
        statistics,
        events,
        /** The uploading console's four controllers, not the game's players. */
        controller_settings,
        machines,
        machine_bandwidth_event_counters,
        machine_ids,
        player_squad_nonces,
    };
}

function parse_campaign_level_complete_results(buffer: Uint8Array) {
    if (buffer.byteLength < k_lsp_campaign_level_complete_results_size) {
        throw new Error(`campaign results are ${buffer.byteLength} bytes, expected ${k_lsp_campaign_level_complete_results_size}`);
    }
    const reader = new c_reader(buffer);

    reader.signature('bclc');
    const version = reader.i32();
    if (version !== k_lsp_campaign_level_complete_results_version) {
        throw new Error(`unsupported campaign results version ${version}`);
    }
    const build_number = reader.i32();
    const campaign_id = reader.i32();
    const map_id = reader.i32();
    const scenario_path = reader.string(k_scenario_path_length);
    const campaign_difficulty = reader.i16();
    const campaign_is_cooperative = reader.bool();

    const player_profiles = reader.array(k_number_of_controllers, () => {
        reader.signature('bppr');
        const profile = {
            name: reader.wstring(k_maximum_player_profile_name_length),
            last_used_gamertag: reader.string(k_player_profile_gamertag_length),
            /** The last level finished on each difficulty, easiest first, as a map ID. */
            completed_solo_levels: reader.array(k_campaign_difficulty_levels_count, () => reader.i32()),
            controller_settings: read_controller_settings(reader),
            appearance: read_player_appearance(reader),
        };
        reader.signature('eppr');
        return profile;
    });
    reader.signature('eclc');
    reader.expect_offset(k_lsp_campaign_level_complete_results_size);

    return {
        version,
        build_number,
        campaign_id,
        map_id,
        scenario_path,
        campaign_difficulty,
        campaign_is_cooperative,
        /** One per controller; a controller with no profile signed in is all zeroes. */
        player_profiles,
    };
}

function read_web_event_local_players(reader: c_reader) {
    return reader
        .array(k_number_of_controllers, () => ({
            xuid: read_xuid(reader),
            gamertag: reader.string(k_gamertag_size),
        }))
        .filter((player) => player.xuid.xuid !== 0n);
}

function parse_web_event(buffer: Uint8Array) {
    if (buffer.byteLength < k_network_web_event_size) {
        throw new Error(`web event is ${buffer.byteLength} bytes, expected ${k_network_web_event_size}`);
    }
    const reader = new c_reader(buffer);

    reader.signature('bnwe');
    const version = reader.u16();
    const payload_version = reader.u16();
    const build_number = reader.u32();
    const event_type = tagToString(reader.u32());
    const payload = reader.bytes(k_network_web_event_payload_size);
    reader.signature('enwe');

    const event = { version, payload_version, build_number, event_type, payload };
    if (version !== 1 || payload_version !== 1) {
        return { ...event, local_cheater: null, remote_cheater: null };
    }

    const body = new c_reader(payload);
    if (event_type === 'lch2') {
        const local_players = read_web_event_local_players(body);
        const context = body.bytes(k_network_web_event_local_cheater_context_length);
        const machine_id = body.u64();
        return { ...event, local_cheater: { local_players, context, machine_id }, remote_cheater: null };
    }
    if (event_type === 'rch2') {
        const game_instance = body.u64();
        const cheating_player_xuid = read_xuid(body);
        const cheating_player_display_name = body.wstring(k_network_web_event_display_name_length);
        const local_players = read_web_event_local_players(body);
        const machine_id = body.u64();
        return {
            ...event,
            local_cheater: null,
            remote_cheater: { game_instance, cheating_player_xuid, cheating_player_display_name, local_players, machine_id },
        };
    }
    return { ...event, local_cheater: null, remote_cheater: null };
}

export type halo2_read_result<T> = { ok: true; value: T } | { ok: false; error: string };

function attempt<T>(parse: () => T): halo2_read_result<T> {
    try {
        return { ok: true, value: parse() };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
}

/** A multiplayer post-game carnage report (`application/x-halo2pcr`), once inflated. */
export const read_halo2_game_results = (buffer: Uint8Array) => attempt(() => parse_game_results(buffer));

/** A campaign level completion (`application/x-halo2campaign`), once inflated. */
export const read_halo2_campaign_results = (buffer: Uint8Array) =>
    attempt(() => parse_campaign_level_complete_results(buffer));

/** A cheater report (`application/x-halo2event`), once inflated. */
export const read_halo2_web_event = (buffer: Uint8Array) => attempt(() => parse_web_event(buffer));

export type halo2_game_results = ReturnType<typeof parse_game_results>;
export type halo2_campaign_results = ReturnType<typeof parse_campaign_level_complete_results>;
export type halo2_web_event = ReturnType<typeof parse_web_event>;
