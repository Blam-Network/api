import { build_zip } from '../../../test/halo2/fixtures';
import {
    halo2_data_mine_file_index,
    halo2_data_mine_session_start_date,
    looks_like_zip,
    read_halo2_data_mine_archive,
} from './datamine-archive';

describe('halo2_data_mine_session_start_date', () => {
    it('reads the time the game put in the session ID', () => {
        expect(halo2_data_mine_session_start_date('Tue_03202007_2014280050F2010203')).toEqual(new Date('2007-03-20T20:14:28Z'));
        // The game falls back to this date when its clock gives it nothing.
        expect(halo2_data_mine_session_start_date('Fri_12311999_235959unknown_system')).toEqual(new Date('1999-12-31T23:59:59Z'));
    });

    it('reads a day of the month the console padded with a space', () => {
        expect(halo2_data_mine_session_start_date('Mon_03 52007_0001020050F2010203')).toEqual(new Date('2007-03-05T00:01:02Z'));
    });

    it('gives nothing for an ID that holds no time', () => {
        expect(halo2_data_mine_session_start_date('')).toBeNull();
        expect(halo2_data_mine_session_start_date('some other session')).toBeNull();
        expect(halo2_data_mine_session_start_date('Tue_13402007_201428x')).toBeNull();
        expect(halo2_data_mine_session_start_date('Tue_03202007_256199x')).toBeNull();
    });
});

describe('halo2_data_mine_file_index', () => {
    it('is the number the game put at the end of the file name', () => {
        expect(halo2_data_mine_file_index('Tue_03202007_2014280050F2010203_0.dmd')).toBe(0);
        expect(halo2_data_mine_file_index('Tue_03202007_2014280050F2010203_17.DMD')).toBe(17);
    });

    it('is stable and in range for any other name', () => {
        for (const name of ['current.dmd', 'x_99999.dmd', 'weird name.dmd']) {
            const index = halo2_data_mine_file_index(name);
            expect(index).toBe(halo2_data_mine_file_index(name));
            expect(index).toBeGreaterThanOrEqual(0);
            expect(index).toBeLessThan(0x800);
        }
    });
});

describe('read_halo2_data_mine_archive', () => {
    const text = (value: string) => Buffer.from(value);

    it('finds the data files, in the archive and in the archives it carries', async () => {
        const stale = build_zip([{ name: 'old_0.dmd', data: text('old zero') }]);
        const archive = build_zip([
            { name: 'session_0.dmd', data: text('zero') },
            { name: 'geometry_stabbed.txt_1', data: text('not a data file') },
            { name: 'session_1.dmd', data: text('one') },
            { name: 'old_3.zip', data: stale },
            { name: 'broken.zip', data: text('PK\x03\x04 not really a zip') },
        ]);

        expect(looks_like_zip(archive)).toBe(true);
        const files = await read_halo2_data_mine_archive(archive);
        expect(files.map((file) => [file.name, file.data.toString()])).toEqual([
            ['session_0.dmd', 'zero'],
            ['session_1.dmd', 'one'],
            ['old_0.dmd', 'old zero'],
        ]);
    });

    it('finds nothing in an archive without data files', async () => {
        expect(await read_halo2_data_mine_archive(build_zip([{ name: 'minidump.dmp', data: text('crash') }]))).toEqual([]);
    });

    it('stops following archives nested deeper than the game makes them', async () => {
        let archive = build_zip([{ name: 'deep_0.dmd', data: text('deep') }]);
        for (let depth = 0; depth < 3; depth++) {
            archive = build_zip([{ name: 'inner.zip', data: archive }]);
        }
        expect(await read_halo2_data_mine_archive(archive)).toEqual([]);
    });

    it('rejects what is not a zip', async () => {
        expect(looks_like_zip(text('MDMP'))).toBe(false);
        await expect(read_halo2_data_mine_archive(text('not a zip at all, but long enough to look for a directory'))).rejects.toThrow();
    });
});
