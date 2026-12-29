/**
 * Builders for the files Halo 2 (Xbox) downloads from Xbox Live title and user storage.
 *
 * Every file opens with `s_network_storage_file_header`; the game rejects one whose checksum,
 * version or size is off (`c_network_storage_item_interface::validate_buffer_contents`).
 */
import { deflateSync } from 'zlib';
import { k_bungienet_user_count } from './constants';

const k_network_storage_file_header_size = 16;

export const k_bungienet_user_file_version = 1;
const k_bungienet_user_file_size = 0x314;

export const k_banned_player_file_version = 1;
const k_banned_player_file_data_size = 0x60008;
const k_banned_player_file_entry_size = 12;
/** The game only searches a list holding fewer than its 0x8000 slots. */
export const k_maximum_banned_players_per_file = 0x8000 - 1;
/** `k_banned_players_download_buffer_max_size`: the largest ban list the game will download. */
export const k_banned_players_download_buffer_max_size = 0x20000;

const crc_table = (() => {
    const table = new Uint32Array(256);
    for (let index = 0; index < 256; index++) {
        let crc = index;
        for (let round = 0; round < 8; round++) {
            crc = (crc & 1) ? ((crc >>> 1) ^ 0xEDB88320) : (crc >>> 1);
        }
        table[index] = crc >>> 0;
    }
    return table;
})();

/** The game's `crc_checksum_buffer` from `crc_new`: CRC-32 without the final inversion. */
export function halo2_crc(buffer: Uint8Array) {
    let crc = 0xFFFFFFFF;
    for (const byte of buffer) {
        crc = (crc >>> 8) ^ crc_table[(crc ^ byte) & 0xFF];
    }
    return crc >>> 0;
}

/** Wraps `payload` in a network storage file header; the checksum covers all that follows it. */
export function build_network_storage_file(version: number, payload: Uint8Array) {
    const file = Buffer.alloc(k_network_storage_file_header_size + payload.byteLength);
    file.writeUInt32LE(version, 4);
    file.writeUInt32LE(file.byteLength, 8);
    file.set(payload, k_network_storage_file_header_size);
    file.writeUInt32LE(halo2_crc(file.subarray(4)), 0);
    return file;
}

/** `runtime_data_compress`: the uncompressed size, big-endian, then a zlib stream. */
export function halo2_data_compress(data: Uint8Array) {
    const compressed = deflateSync(data, { level: 9 });
    const output = Buffer.alloc(4 + compressed.byteLength);
    output.writeUInt32BE(data.byteLength, 0);
    output.set(compressed, 4);
    return output;
}

/** `bungienet_user.dat`: the role (`e_bungienet_user`) the game shows for one player. */
export function build_bungienet_user_file(role: number) {
    if (!Number.isInteger(role) || role <= 0 || role >= k_bungienet_user_count) {
        throw new RangeError(`bungienet user role ${role} is not one the game accepts`);
    }
    const payload = Buffer.alloc(k_bungienet_user_file_size - k_network_storage_file_header_size);
    payload.writeInt32LE(role, 0);
    return build_network_storage_file(k_bungienet_user_file_version, payload);
}

export type banned_player_file_entry = { id: bigint; flags: number };

/**
 * One bucket of `multiplayer_banned_player_listNNN.dat` or `multiplayer_banned_machine_listNNN.dat`:
 * the compressed `s_banned_player_file_data`, its entries in the ascending ID order the game checks.
 */
export function build_banned_players_file(entries: readonly banned_player_file_entry[]) {
    const flags_by_id = new Map<bigint, number>();
    for (const entry of entries) {
        const id = BigInt.asUintN(64, entry.id);
        if (id === 0n || entry.flags === 0) {
            continue;
        }
        flags_by_id.set(id, ((flags_by_id.get(id) ?? 0) | entry.flags) >>> 0);
    }
    const sorted = [...flags_by_id.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    if (sorted.length > k_maximum_banned_players_per_file) {
        throw new RangeError(`${sorted.length} bans do not fit in one banned players file`);
    }

    const data = Buffer.alloc(k_banned_player_file_data_size);
    data.writeInt32LE(k_banned_player_file_version, 0);
    data.writeInt32LE(sorted.length, 4);
    sorted.forEach(([id, flags], index) => {
        const offset = 8 + index * k_banned_player_file_entry_size;
        data.writeBigUInt64LE(id, offset);
        data.writeUInt32LE(flags, offset + 8);
    });

    const file = build_network_storage_file(k_banned_player_file_version, halo2_data_compress(data));
    if (file.byteLength > k_banned_players_download_buffer_max_size) {
        throw new RangeError(`banned players file is ${file.byteLength} bytes, more than the game downloads`);
    }
    return file;
}

/** The bucket a player's XUID or a console's machine ID falls in. */
export const banned_players_bucket_index = (id: bigint, bucket_count: number) =>
    Number(BigInt.asUintN(64, id) % BigInt(bucket_count));
