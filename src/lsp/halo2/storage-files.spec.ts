import { inflateSync } from 'zlib';
import {
    banned_players_bucket_index,
    build_banned_players_file,
    build_bungienet_user_file,
    halo2_crc,
    k_banned_players_download_buffer_max_size,
} from './storage-files';

/** `c_network_storage_item_interface::validate_buffer_contents`, for a file of `version`. */
function validate_network_storage_file(file: Buffer, version: number) {
    expect(file.byteLength).toBeGreaterThan(16);
    expect(file.readUInt32LE(8)).toBe(file.byteLength);
    expect(file.readUInt32LE(4)).toBe(version);
    expect(file.readUInt32LE(0)).toBe(halo2_crc(file.subarray(4)));
    return file.subarray(16);
}

describe('halo2_crc', () => {
    it('is CRC-32 without the final inversion', () => {
        // The standard check value for "123456789" is 0xCBF43926; the game keeps its complement.
        expect(halo2_crc(Buffer.from('123456789'))).toBe((~0xCBF43926) >>> 0);
    });
});

describe('build_bungienet_user_file', () => {
    it('is the size the game reads into, with the role after the header', () => {
        const file = build_bungienet_user_file(7);
        expect(file.byteLength).toBe(0x314);
        const payload = validate_network_storage_file(file, 1);
        expect(payload.readInt32LE(0)).toBe(7);
        expect(payload.subarray(4).every((byte) => byte === 0)).toBe(true);
    });

    it('refuses roles the game does not accept', () => {
        expect(() => build_bungienet_user_file(0)).toThrow(RangeError);
        expect(() => build_bungienet_user_file(8)).toThrow(RangeError);
    });
});

describe('build_banned_players_file', () => {
    /** What `decompress_download` and `c_banned_players_file::verify` require. */
    function read_banned_players_file(file: Buffer) {
        expect(file.byteLength).toBeLessThanOrEqual(k_banned_players_download_buffer_max_size);
        const payload = validate_network_storage_file(file, 1);
        expect(payload.readUInt32BE(0)).toBe(0x60008);
        const data = inflateSync(payload.subarray(4));
        expect(data.byteLength).toBe(0x60008);
        expect(data.readInt32LE(0)).toBe(1);

        const count = data.readInt32LE(4);
        const entries = Array.from({ length: count }, (_, index) => ({
            id: data.readBigUInt64LE(8 + index * 12),
            flags: data.readUInt32LE(16 + index * 12),
        }));
        entries.slice(1).forEach((entry, index) => expect(entries[index].id < entry.id).toBe(true));
        return entries;
    }

    it('writes an empty list', () => {
        expect(read_banned_players_file(build_banned_players_file([]))).toEqual([]);
    });

    it('sorts by ID as unsigned, merges duplicates and drops entries that ban nothing', () => {
        const entries = read_banned_players_file(build_banned_players_file([
            { id: 0xFA00000000000001n, flags: 2 },
            { id: 5n, flags: 2 },
            { id: 0x0009000000000001n, flags: 1 },
            { id: 5n, flags: 1 },
            { id: 9n, flags: 0 },
            { id: 0n, flags: 2 },
        ]));
        expect(entries).toEqual([
            { id: 5n, flags: 3 },
            { id: 0x0009000000000001n, flags: 1 },
            { id: 0xFA00000000000001n, flags: 2 },
        ]);
    });

    it('refuses a list too large for the game to download', () => {
        let seed = 12345n;
        const random_ids = Array.from({ length: 30000 }, () => {
            seed = BigInt.asUintN(64, seed * 6364136223846793005n + 1442695040888963407n);
            return { id: seed | 1n, flags: 2 };
        });
        expect(() => build_banned_players_file(random_ids)).toThrow(RangeError);
    });
});

describe('banned_players_bucket_index', () => {
    it('is the ID modulo the bucket count', () => {
        expect(banned_players_bucket_index(0x0009000000000081n, 128)).toBe(1);
        expect(banned_players_bucket_index(0xFA00000000000021n, 32)).toBe(1);
        expect(banned_players_bucket_index(0xFFFFFFFFFFFFFFFFn, 128)).toBe(127);
    });
});
