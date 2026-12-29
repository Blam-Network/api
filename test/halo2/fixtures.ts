/**
 * Builds the uploads Halo 2 sends, the way the game does: the struct is filled with 0xCD, then
 * every field is written in the order `game/game_lsp_statistics.h` declares it.
 */
import { deflateRawSync, deflateSync } from 'zlib';

const tag = (text: string) =>
    ((text.charCodeAt(0) << 24) | (text.charCodeAt(1) << 16) | (text.charCodeAt(2) << 8) | text.charCodeAt(3)) >>> 0;

class c_writer {
    public offset = 0;
    public readonly buffer: Buffer;

    constructor(size: number) {
        this.buffer = Buffer.alloc(size, 0xCD);
    }

    u8(value: number) { this.buffer.writeUInt8(value & 0xFF, this.offset); this.offset += 1; }
    i8(value: number) { this.buffer.writeInt8(value, this.offset); this.offset += 1; }
    bool(value: boolean) { this.u8(value ? 1 : 0); }
    u16(value: number) { this.buffer.writeUInt16LE(value, this.offset); this.offset += 2; }
    i16(value: number) { this.buffer.writeInt16LE(value, this.offset); this.offset += 2; }
    u32(value: number) { this.buffer.writeUInt32LE(value >>> 0, this.offset); this.offset += 4; }
    i32(value: number) { this.buffer.writeInt32LE(value, this.offset); this.offset += 4; }
    u64(value: bigint) { this.buffer.writeBigUInt64LE(value, this.offset); this.offset += 8; }
    f32(value: number) { this.buffer.writeFloatLE(value, this.offset); this.offset += 4; }
    signature(text: string) { this.u32(tag(text)); }
    /** Checks the writer has reached `expected`, an offset the game's own layout asserts give. */
    expect_offset(expected: number, what: string) {
        if (this.offset !== expected) {
            throw new Error(`${what} at 0x${this.offset.toString(16)}, expected 0x${expected.toString(16)}`);
        }
    }
    /** Leaves the 0xCD fill in place, as the compiler's padding does. */
    pad(size: number) { this.offset += size; }

    bytes(value: Uint8Array | number[]) {
        this.buffer.set(value, this.offset);
        this.offset += value.length;
    }

    zeroes(size: number) {
        this.buffer.fill(0, this.offset, this.offset + size);
        this.offset += size;
    }

    wstring(text: string, characters: number) {
        const start = this.offset;
        this.zeroes(characters * 2);
        this.buffer.write(text, start, 'utf16le');
    }

    string(text: string, size: number) {
        const start = this.offset;
        this.zeroes(size);
        this.buffer.write(text, start, 'latin1');
    }
}

export type fixture_player = {
    xuid: bigint;
    user_flags?: number;
    name: string;
    machine_index: number;
    team_index: number;
    standing: number;
    score: number;
    /** By `e_game_results_statistic`. */
    statistics?: Record<number, number>;
    /** By `e_game_results_medal`. */
    medals?: Record<number, number>;
    /** By `e_game_results_tracked_damage_type`, each the seven `e_game_results_damage_statistic`. */
    damage?: Record<number, number[]>;
    /** Kills and deaths against each opponent, by player index. */
    versus?: Record<number, [number, number]>;
    squad_nonce?: number[];
};

export type fixture_event =
    | { type: 'kill'; time: number; killer: number; dead: number; killer_position: number[]; dead_position: number[]; kill_type: number }
    | { type: 'carry' | 'score'; time: number; player: number; position: number[]; weapon_index: number; subtype: number };

export type fixture_game = {
    version?: number;
    build_number?: number;
    hopper_identifier?: number;
    hopper_name?: string;
    hopper_ranked?: boolean;
    game_instance: bigint;
    variant_name: string;
    game_engine_index: number;
    map_id: number;
    scenario_path: string;
    start_time: number;
    finish_time: number;
    players: Record<number, fixture_player>;
    teams: Record<number, { standing: number; score: number; statistics?: Record<number, number> }>;
    machines: Record<number, { identifier: number[]; machine_id: bigint; host: boolean; bandwidth_events?: number[] }>;
    events?: fixture_event[];
};

const statistic_array = (values: Record<number, number> | undefined, used: number, capacity: number) =>
    Array.from({ length: capacity }, (_, index) => (index < used ? values?.[index] ?? 0 : undefined));

export function build_game_results(game: fixture_game) {
    const writer = new c_writer(0x152F4);
    const statistic = (value: number | undefined) => (value === undefined ? writer.pad(2) : writer.u16(value));

    writer.signature('bgrs');
    writer.i16(game.version ?? 6);
    writer.u16(2);
    writer.i32(game.build_number ?? 9809);
    writer.i32(game.hopper_identifier ?? -1);
    for (let language = 0; language < 9; language++) {
        writer.wstring(game.hopper_name ?? '', 16);
    }
    writer.bool(game.hopper_ranked ?? false);
    writer.bool(false);
    writer.bool(false);
    writer.pad(1);
    writer.u64(game.game_instance);

    writer.signature('bgvr');
    writer.wstring(game.variant_name, 32);
    writer.i32(game.game_engine_index);
    writer.signature('buvr');
    writer.i32(1);   // round_setting
    writer.i32(50);  // score_to_win_round
    writer.i32(720); // round_time_limit
    writer.i32(16);  // maximum_players
    writer.i32(5);   // respawn_time
    writer.i8(2);    // weapon_set
    writer.i8(3);    // starting_equipment_primary
    writer.i8(-1);   // starting_equipment_secondary
    writer.signature('euvr');
    writer.signature('egvr');

    writer.i32(game.map_id);
    writer.string(game.scenario_path, 260);
    writer.bool(true);
    writer.u32(game.start_time);
    writer.bool(true);
    writer.u32(game.finish_time);
    writer.bool(false);
    writer.bool(false);
    writer.bool(false);

    for (let index = 0; index < 16; index++) {
        const player = game.players[index];
        writer.signature('bgpd');
        writer.bool(!!player);
        writer.i8(player?.machine_index ?? 0);
        writer.u64(player?.xuid ?? 0n);
        writer.u32(player?.user_flags ?? 0);
        writer.signature('bpcn');
        writer.wstring(player?.name ?? '', 32);
        writer.signature('bpap');
        writer.bytes(player ? [1, 2, 3, 4] : [0, 0, 0, 0]);
        writer.i8(player ? 1 : 0);
        writer.u8(player ? 12 : 0);
        writer.u8(player ? 34 : 0);
        writer.u8(player ? 3 : 0);
        writer.signature('epap');
        writer.wstring(player ? 'clan' : '', 16);
        writer.zeroes(12);
        writer.u8(player?.team_index ?? 0);
        writer.u8(0);  // handicap_level
        writer.u8(player ? 17 : 0); // displayed_skill
        writer.u8(player ? 18 : 0); // overall_skill
        writer.i8(0);  // is_griefer
        writer.u8(player ? 1 : 0);  // bungienet_user_role
        writer.i32(game.hopper_identifier ?? -1);
        writer.i16(player ? 19 : 0);
        writer.i16(player ? 20 : 0);
        writer.i32(player ? 2100 : 0);
        writer.signature('epcn');
        writer.i8(player?.standing ?? 0);
        writer.i8(0);
        writer.i16(player?.score ?? 0);
        writer.signature('egpd');
    }

    for (let index = 0; index < 16; index++) {
        const team = game.teams[index];
        writer.bool(!!team);
        writer.i8(team?.standing ?? 0);
        writer.i16(team?.score ?? 0);
        writer.i16(0);
        writer.i32(0);
        writer.zeroes(12);
    }

    writer.signature('bsta');
    for (let index = 0; index < 16; index++) {
        const player = game.players[index];
        writer.signature('bpst');
        writer.i32(45);
        statistic_array(player?.statistics, 45, 64).forEach(statistic);
        writer.i32(32);
        statistic_array(player?.medals, 32, 48).forEach(statistic);
        writer.i32(45);
        for (let damage_type = 0; damage_type < 64; damage_type++) {
            if (damage_type >= 45) {
                writer.pad(37);
                continue;
            }
            const damage = player?.damage?.[damage_type];
            writer.bool(!!damage);
            // The game writes its count of damage types here and fills every slot from memory that
            // belongs to later damage types, so the slots past the seventh hold junk.
            writer.i32(45);
            for (let slot = 0; slot < 16; slot++) {
                writer.u16(slot < 7 ? damage?.[slot] ?? 0 : 0x7777);
            }
        }
        writer.signature('epst');
    }
    for (let index = 0; index < 16; index++) {
        for (let opponent = 0; opponent < 16; opponent++) {
            const [kills, deaths] = game.players[index]?.versus?.[opponent] ?? [0, 0];
            writer.i32(2);
            writer.u16(kills);
            writer.u16(deaths);
        }
    }
    for (let index = 0; index < 16; index++) {
        writer.i32(45);
        statistic_array(game.teams[index]?.statistics, 45, 64).forEach(statistic);
    }
    writer.signature('esta');

    writer.signature('beve');
    for (let index = 0; index < 1000; index++) {
        const event = game.events?.[index];
        const start = writer.offset;
        writer.zeroes(36);
        writer.offset = start;
        if (event?.type === 'kill') {
            writer.i8(1);
            writer.i8(event.killer);
            writer.i8(event.dead);
            writer.pad(1);
            event.killer_position.forEach((value) => writer.f32(value));
            event.dead_position.forEach((value) => writer.f32(value));
            writer.i32(event.kill_type);
        } else if (event) {
            writer.i8(event.type === 'carry' ? 2 : 3);
            writer.i8(event.player);
            writer.i8(-1);
            writer.pad(1);
            event.position.forEach((value) => writer.f32(value));
            writer.i32(event.weapon_index);
            writer.i32(event.subtype);
        }
        writer.offset = start + 32;
        writer.u32(event?.time ?? 0);
    }
    writer.signature('eeve');

    for (let controller = 0; controller < 4; controller++) {
        writer.signature('bcon');
        writer.u32(controller === 0 ? 5 : 0);
        writer.u8(0);
        writer.u8(0);
        writer.u8(3);
        writer.signature('econ');
    }

    for (let index = 0; index < 16; index++) {
        const machine = game.machines[index];
        writer.signature('bmac');
        writer.bytes(machine?.identifier ?? [0, 0, 0, 0, 0, 0]);
        writer.bool(!!machine);
        writer.bool(!!machine);
        writer.bool(machine?.host ?? false);
        writer.bool(machine?.host ?? false);
        writer.bool(false);
        writer.signature('emac');
    }
    writer.expect_offset(0x150B8, 'end_signature');
    writer.signature('egrs');

    writer.signature('bgrs');
    writer.expect_offset(0x150C0, 'bandwidth counters');
    for (let index = 0; index < 16; index++) {
        writer.signature('bmac');
        (game.machines[index]?.bandwidth_events ?? [0, 0, 0, 0, 0]).forEach((value) => writer.i16(value));
        writer.signature('emac');
    }
    writer.signature('egrs');

    writer.signature('bgrs');
    writer.expect_offset(0x151E8, 'machine IDs');
    for (let index = 0; index < 16; index++) {
        writer.u64(game.machines[index]?.machine_id ?? 0n);
    }
    writer.signature('egrs');

    writer.signature('bgrs');
    writer.expect_offset(0x15270, 'squad nonces');
    for (let index = 0; index < 16; index++) {
        writer.bytes(game.players[index]?.squad_nonce ?? [0, 0, 0, 0, 0, 0, 0, 0]);
    }
    writer.signature('egrs');
    writer.expect_offset(0x152F4, 'game results');

    return writer.buffer;
}

export type fixture_campaign = {
    build_number?: number;
    campaign_id: number;
    map_id: number;
    scenario_path: string;
    difficulty: number;
    cooperative: boolean;
    profiles: Record<number, { name: string; gamertag: string; completed_solo_levels: number[] }>;
};

export function build_campaign_results(campaign: fixture_campaign) {
    const writer = new c_writer(827);
    writer.signature('bclc');
    writer.i32(1);
    writer.i32(campaign.build_number ?? 9809);
    writer.i32(campaign.campaign_id);
    writer.i32(campaign.map_id);
    writer.string(campaign.scenario_path, 260);
    writer.i16(campaign.difficulty);
    writer.bool(campaign.cooperative);
    for (let controller = 0; controller < 4; controller++) {
        const profile = campaign.profiles[controller];
        writer.signature('bppr');
        writer.wstring(profile?.name ?? '', 32);
        writer.string(profile?.gamertag ?? '', 16);
        (profile?.completed_solo_levels ?? [0, 0, 0, 0]).forEach((level) => writer.i32(level));
        writer.signature('bcon');
        writer.u32(profile ? 9 : 0);
        writer.u8(profile ? 1 : 0);
        writer.u8(profile ? 2 : 0);
        writer.u8(profile ? 3 : 0);
        writer.signature('econ');
        writer.signature('bpap');
        writer.bytes(profile ? [4, 5, 6, 7] : [0, 0, 0, 0]);
        writer.i8(0);
        writer.u8(profile ? 8 : 0);
        writer.u8(profile ? 9 : 0);
        writer.u8(0);
        writer.signature('epap');
        writer.signature('eppr');
    }
    writer.signature('eclc');
    writer.expect_offset(827, 'campaign results');
    return writer.buffer;
}

type fixture_local_player = { xuid: bigint; gamertag: string };

function write_web_event(event_type: string, build_number: number, write_payload: (writer: c_writer) => void) {
    const writer = new c_writer(0x21C);
    writer.buffer.fill(0);
    writer.signature('bnwe');
    writer.u16(1);
    writer.u16(1);
    writer.u32(build_number);
    writer.signature(event_type);
    const payload_start = writer.offset;
    write_payload(writer);
    writer.offset = payload_start + 0x208;
    writer.signature('enwe');
    return writer.buffer;
}

function write_local_players(writer: c_writer, players: fixture_local_player[]) {
    for (let controller = 0; controller < 4; controller++) {
        writer.u64(players[controller]?.xuid ?? 0n);
        writer.u32(0);
        writer.string(players[controller]?.gamertag ?? '', 16);
    }
}

export function build_remote_cheater_event(event: {
    game_instance: bigint;
    cheater_xuid: bigint;
    cheater_name: string;
    machine_id: bigint;
    local_players: fixture_local_player[];
    build_number?: number;
}) {
    return write_web_event('rch2', event.build_number ?? 9809, (writer) => {
        writer.u64(event.game_instance);
        writer.u64(event.cheater_xuid);
        writer.u32(0);
        writer.wstring(event.cheater_name, 32);
        write_local_players(writer, event.local_players);
        writer.u64(event.machine_id);
    });
}

export function build_local_cheater_event(event: { context: string; machine_id: bigint; local_players: fixture_local_player[] }) {
    return write_web_event('lch2', 9809, (writer) => {
        write_local_players(writer, event.local_players);
        writer.string(event.context, 400);
        writer.u64(event.machine_id);
    });
}

/** `network_webstats_submit`: the upload header, then the compressed data with its own size header. */
export function wrap_webstats_upload(data: Uint8Array) {
    const compressed = deflateSync(data);
    const upload = Buffer.alloc(12 + compressed.byteLength);
    upload.writeUInt32LE(upload.byteLength, 0);
    upload.writeUInt32LE(1, 4);
    upload.writeUInt32BE(data.byteLength, 8);
    upload.set(compressed, 12);
    return upload;
}

/** The request `c_http_stream` writes: HTTP/1.0, one file part named "upload", quoted extra headers. */
export function build_halo2_upload_request(
    url: string,
    content_type: string,
    body: Uint8Array,
    options: { filename?: string; headers?: Record<string, string> } = {},
) {
    const mime_header = Buffer.from(
        `--BUNGIEr0x0rz\r\nContent-Disposition: form-data; name="upload"; filename="${options.filename ?? 'blob'}"\r\nContent-Type: ${content_type}\r\n\r\n`,
        'latin1');
    const mime_footer = Buffer.from('\r\n--BUNGIEr0x0rz--\r\n', 'latin1');
    const extra_headers = Object.entries(options.headers ?? {}).map(([key, value]) => `${key}: "${value}"\r\n`).join('');
    const http_header = Buffer.from(
        `POST ${url} HTTP/1.0\r\nContent-type: multipart/form-data; boundary=BUNGIEr0x0rz\r\nContent-Length: ${mime_header.length + body.length + mime_footer.length}\r\n${extra_headers}\r\n`,
        'latin1');
    return Buffer.concat([http_header, mime_header, body, mime_footer]);
}

/**
 * `c_http_client::parse_http_response`: whether Halo 2 takes `response` as a completed upload.
 * Null while the game would keep reading, true for success, false for "unexpected response".
 */
export function halo2_accepts_upload_response(response: Buffer): boolean | null {
    const k_http_response_size = 512;
    // The game reads up to 511 bytes into its buffer and parses it as a C string.
    const text = response.subarray(0, k_http_response_size - 1).toString('latin1').split('\0')[0];
    const content_length_header = 'Content-Length: ';
    const index = text.indexOf(content_length_header);
    if (index === -1) {
        return null;
    }
    const value_start = index + content_length_header.length;
    const end_of_line = text.indexOf('\r\n', value_start);
    if (end_of_line === -1) {
        return null;
    }
    const content_length = parseInt(text.substring(value_start, end_of_line), 10) || 0;
    const body_index = end_of_line + 4;
    if (body_index + content_length > text.length) {
        return null;
    }
    return text.substring(body_index, body_index + content_length) === 'DONE';
}

const crc32_table = Array.from({ length: 256 }, (_, index) => {
    let crc = index;
    for (let round = 0; round < 8; round++) {
        crc = (crc & 1) ? ((crc >>> 1) ^ 0xEDB88320) : (crc >>> 1);
    }
    return crc >>> 0;
});

function crc32(data: Uint8Array) {
    let crc = 0xFFFFFFFF;
    for (const byte of data) {
        crc = (crc >>> 8) ^ crc32_table[(crc ^ byte) & 0xFF];
    }
    return (~crc) >>> 0;
}

/** A zip archive of deflated entries, as the game's own `zipOpen` and `zipWriteInFileInZip` make one. */
export function build_zip(entries: { name: string; data: Uint8Array }[]) {
    const local_parts: Buffer[] = [];
    const central_parts: Buffer[] = [];
    let offset = 0;
    for (const { name, data } of entries) {
        const name_bytes = Buffer.from(name, 'latin1');
        const compressed = deflateRawSync(data);
        const checksum = crc32(data);

        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034B50, 0);
        local.writeUInt16LE(20, 4);  // version needed
        local.writeUInt16LE(8, 8);   // deflate
        local.writeUInt32LE(checksum, 14);
        local.writeUInt32LE(compressed.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(name_bytes.length, 26);

        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014B50, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(8, 10);
        central.writeUInt32LE(checksum, 16);
        central.writeUInt32LE(compressed.length, 20);
        central.writeUInt32LE(data.length, 24);
        central.writeUInt16LE(name_bytes.length, 28);
        central.writeUInt32LE(offset, 42);

        local_parts.push(local, name_bytes, compressed);
        central_parts.push(central, name_bytes);
        offset += local.length + name_bytes.length + compressed.length;
    }

    const central_directory = Buffer.concat(central_parts);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054B50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(central_directory.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...local_parts, central_directory, end]);
}
