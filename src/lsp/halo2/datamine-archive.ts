/**
 * Halo 2's data mine uploads. The game zips its `.dmd` data files and posts the archive to the debug
 * server (`data_mining/data_mining.cpp`); a crash archive can carry such an archive inside it.
 */
import * as yauzl from 'yauzl';

const DATA_MINE_FILE_REGEX = /\.dmd$/i;
const ARCHIVE_REGEX = /\.zip$/i;

/** The game adds the archives of earlier sessions that never uploaded, so one level of nesting is normal. */
const MAXIMUM_ARCHIVE_DEPTH = 3;
const MAXIMUM_ENTRY_COUNT = 512;
const MAXIMUM_ENTRY_SIZE = 64 * 1024 * 1024;
const MAXIMUM_TOTAL_SIZE = 256 * 1024 * 1024;

/** The most records one data file holds, by the reader's own limit; a file's records are numbered below it. */
export const k_halo2_data_mine_file_record_capacity = 0x100000;
/** File indices that keep a record's number inside a 32-bit integer. */
const k_halo2_data_mine_file_index_count = 0x800;

export type halo2_data_mine_file = { name: string; data: Buffer };

export const looks_like_zip = (buffer: Uint8Array) =>
    buffer.byteLength >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4B && buffer[2] === 0x03 && buffer[3] === 0x04;

type budget = { entries: number; bytes: number };

class ArchiveTooLargeError extends Error {
    constructor() {
        super('archive is larger than a data mine upload can be');
    }
}

function open_zip(buffer: Buffer): Promise<yauzl.ZipFile> {
    return new Promise((resolve, reject) => {
        yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, zipfile) => (error ? reject(error) : resolve(zipfile)));
    });
}

function read_entry(zipfile: yauzl.ZipFile, entry: yauzl.Entry): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        zipfile.openReadStream(entry, (error, stream) => {
            if (error) {
                reject(error);
                return;
            }
            const chunks: Buffer[] = [];
            stream.on('data', (chunk: Buffer) => chunks.push(chunk));
            stream.on('error', reject);
            stream.on('end', () => resolve(Buffer.concat(chunks)));
        });
    });
}

async function collect(buffer: Buffer, depth: number, limits: budget, files: halo2_data_mine_file[]) {
    const zipfile = await open_zip(buffer);
    await new Promise<void>((resolve, reject) => {
        zipfile.on('error', reject);
        zipfile.on('end', resolve);
        zipfile.on('entry', (entry: yauzl.Entry) => {
            (async () => {
                const name = entry.fileName.split(/[\\/]/).pop() ?? '';
                const is_data_file = DATA_MINE_FILE_REGEX.test(name);
                const is_archive = ARCHIVE_REGEX.test(name) && depth < MAXIMUM_ARCHIVE_DEPTH;
                if (is_data_file || is_archive) {
                    limits.entries += 1;
                    limits.bytes += entry.uncompressedSize;
                    if (limits.entries > MAXIMUM_ENTRY_COUNT
                        || entry.uncompressedSize > MAXIMUM_ENTRY_SIZE
                        || limits.bytes > MAXIMUM_TOTAL_SIZE) {
                        throw new ArchiveTooLargeError();
                    }

                    // yauzl checks that an entry inflates to the size the archive states for it.
                    const data = await read_entry(zipfile, entry);
                    if (is_data_file) {
                        files.push({ name, data });
                    } else {
                        // An archive inside that does not open is not worth losing the rest for.
                        await collect(data, depth + 1, limits, files).catch((error) => {
                            if (error instanceof ArchiveTooLargeError) throw error;
                        });
                    }
                }
                zipfile.readEntry();
            })().catch((error) => {
                zipfile.close();
                reject(error);
            });
        });
        zipfile.readEntry();
    });
}

/** Every `.dmd` data file in an uploaded archive, including those in the archives it carries. */
export async function read_halo2_data_mine_archive(archive: Buffer): Promise<halo2_data_mine_file[]> {
    const files: halo2_data_mine_file[] = [];
    await collect(archive, 1, { entries: 0, bytes: 0 }, files);
    return files;
}

/**
 * When a session began, from its ID. The game builds the ID from the console's clock as
 * `Tue_03202007_201428` followed by the system name (`network_debug_dump.cpp`), and its data files
 * do not carry the time anywhere else. The clock's time zone is unknown; it is read as UTC.
 */
export function halo2_data_mine_session_start_date(sessionid: string): Date | null {
    const match = /^[A-Za-z]{3}_(\d{2})([ \d]\d)(\d{4})_(\d{2})(\d{2})(\d{2})/.exec(sessionid);
    if (!match) {
        return null;
    }
    const [month, day, year, hour, minute, second] = match.slice(1).map((part) => Number(part.trim()));
    const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    const valid = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
        && hour < 24 && minute < 60 && second < 60;
    return valid ? date : null;
}

/**
 * The number of a session's data file, from its name (`<session id>_<index>.dmd`). The game does
 * not number its records, so a record is known by its file's index and its place in the file.
 */
export function halo2_data_mine_file_index(name: string): number {
    const match = /_(\d+)\.dmd$/i.exec(name);
    if (match && Number(match[1]) < k_halo2_data_mine_file_index_count) {
        return Number(match[1]);
    }
    // A name the game would not give: a stable index all the same, so a second upload lands on the first.
    let hash = 0;
    for (const character of name.toLowerCase()) {
        hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
    }
    return hash % k_halo2_data_mine_file_index_count;
}
