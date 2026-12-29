/**
 * Sends the requests Halo 2 sends, byte for byte, to the real controllers, and checks the replies
 * the way the game's own HTTP client does. Only the database and the other titles are faked.
 */
import { INestApplication, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { encode_datamine_file } from '@blamnetwork/datamine/events';
import { existsSync, readdirSync, readFileSync } from 'fs';
import { connect } from 'net';
import { join } from 'path';
import { inflateSync } from 'zlib';
import { PrismaService } from 'src/db/prisma.service';
import { ILoggerSymbol } from 'src/ILogger';
import { TitleStorageController } from 'src/lsp/controllers/titlestorage.controller';
import { UploadServerController } from 'src/lsp/controllers/uploadserver.controller';
import { UserStorageController } from 'src/lsp/controllers/userstorage.controller';
import { Halo2CarnageReportService } from 'src/lsp/halo2/carnagereport.service';
import { Halo2StorageService } from 'src/lsp/halo2/storage.service';
import { halo2_crc } from 'src/lsp/halo2/storage-files';
import { Halo2UploadService } from 'src/lsp/halo2/upload.service';
import { Halo3PopulationService } from 'src/lsp/halo3/population.service';
import { Halo3UploadService } from 'src/lsp/halo3/upload.service';
import { Halo3UserService } from 'src/lsp/halo3/user.service';
import { configureLSPMiddleware } from 'src/lsp/lsp.module';
import { HaloReachPopulationService } from 'src/lsp/haloreach/population.service';
import { HaloReachUploadService } from 'src/lsp/haloreach/upload.service';
import { HaloReachUserService } from 'src/lsp/haloreach/user.service';
import { CompressionService } from 'src/lsp/services/compression.service';
import { DatamineUploadService } from 'src/lsp/services/datamineupload.service';
import { UploadService } from 'src/lsp/services/upload.service';
import {
    build_campaign_results,
    build_game_results,
    build_halo2_upload_request,
    build_remote_cheater_event,
    build_zip,
    halo2_accepts_upload_response,
    wrap_webstats_upload,
} from './fixtures';

type call = { model: string; method: string; args: any };

function fake_prisma() {
    const calls: call[] = [];
    const rows: Record<string, any[]> = {};
    const datamine_sessions: any[] = [];
    const datamine_session = {
        findUnique: async ({ where: { sessionid_session_start_date: key } }: any) =>
            datamine_sessions.find((session) => session.sessionid === key.sessionid
                && session.session_start_date.getTime() === key.session_start_date.getTime()) ?? null,
        create: async ({ data }: any) => {
            const session = { id: `session-${datamine_sessions.length}`, ...data };
            datamine_sessions.push(session);
            return session;
        },
    };
    const model = (name: string) => ({
        deleteMany: async (args: any) => { calls.push({ model: name, method: 'deleteMany', args }); return { count: 0 }; },
        create: async (args: any) => { calls.push({ model: name, method: 'create', args }); return { id: `${name}-id` }; },
        createMany: async (args: any) => { calls.push({ model: name, method: 'createMany', args }); return { count: args.data.length }; },
        findMany: async () => rows[name] ?? [],
        findUnique: async (args: any) =>
            (rows[name] ?? []).find((row) => row.player_xuid.toFixed(0) === args.where.player_xuid) ?? null,
    });
    const models = {
        halo2_game: model('halo2_game'),
        halo2_game_player_weapon: model('halo2_game_player_weapon'),
        halo2_game_player_versus: model('halo2_game_player_versus'),
        halo2_campaign_report: model('halo2_campaign_report'),
        halo2_web_event: model('halo2_web_event'),
        halo2_banned_player: model('halo2_banned_player'),
        halo2_banned_machine: model('halo2_banned_machine'),
        halo2_bungienet_user: model('halo2_bungienet_user'),
        datamine_session,
        datamine_event: model('datamine_event'),
        datamine_event_parameter: model('datamine_event_parameter'),
    };
    return {
        calls, rows, datamine_sessions,
        client: { ...models, $transaction: async (run: (tx: typeof models) => unknown) => run(models) },
    };
}

/** A Prisma `Decimal`, as far as the storage service uses one. */
const decimal = (value: bigint) => ({ toFixed: () => value.toString() });

function send(port: number, request: Buffer): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        const socket = connect(port, '127.0.0.1', () => socket.write(request));
        socket.on('data', (chunk) => chunks.push(chunk));
        socket.on('close', () => resolve(Buffer.concat(chunks)));
        socket.on('error', reject);
    });
}

const get = (port: number, path: string) => send(port, Buffer.from(`GET ${path} HTTP/1.0\r\n\r\n`));

function split_response(response: Buffer) {
    const separator = response.indexOf('\r\n\r\n');
    const [status_line, ...header_lines] = response.subarray(0, separator).toString('latin1').split('\r\n');
    return { status: Number(status_line.split(' ')[1]), header_lines, body: response.subarray(separator + 4) };
}

async function until(condition: () => boolean) {
    for (let attempt = 0; attempt < 200 && !condition(); attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(condition()).toBe(true);
}

/** Applies the LSP server's own middleware to the controllers under test. */
@Module({})
class LSPMiddlewareModule implements NestModule {
    configure(consumer: MiddlewareConsumer) {
        configureLSPMiddleware(consumer);
    }
}

describe('Halo 2 LSP', () => {
    let app: INestApplication;
    let port: number;
    const prisma = fake_prisma();
    const stored: Express.Multer.File[] = [];
    const logger = { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() };
    const other_title = () => ({ handleUpload: jest.fn(async () => undefined) });

    beforeAll(async () => {
        const module = await Test.createTestingModule({
            imports: [LSPMiddlewareModule],
            controllers: [UploadServerController, TitleStorageController, UserStorageController],
            providers: [
                CompressionService,
                Halo2UploadService,
                Halo2CarnageReportService,
                Halo2StorageService,
                { provide: ILoggerSymbol, useValue: logger },
                { provide: PrismaService, useValue: prisma.client },
                {
                    provide: UploadService,
                    useValue: { handleDebug: jest.fn(), storeUploadedFile: async (upload: Express.Multer.File) => { stored.push(upload); } },
                },
                { provide: Halo3UploadService, useValue: other_title() },
                { provide: HaloReachUploadService, useValue: other_title() },
                DatamineUploadService,
                { provide: Halo3PopulationService, useValue: {} },
                { provide: HaloReachPopulationService, useValue: {} },
                { provide: Halo3UserService, useValue: {} },
                { provide: HaloReachUserService, useValue: {} },
            ],
        }).compile();
        app = module.createNestApplication();
        // As the LSP server does: CORS puts a header on every reply before the controller runs.
        app.enableCors();
        await app.listen(0, '127.0.0.1');
        port = app.getHttpServer().address().port;
    });

    afterAll(async () => {
        await app.close();
    });

    beforeEach(() => {
        prisma.calls.length = 0;
        stored.length = 0;
        Object.values(logger).forEach((method) => method.mockClear());
    });

    const created = (model: string) => prisma.calls.find((call) => call.model === model && call.method === 'create')?.args.data;
    const no_warnings = () => {
        expect(logger.warn).not.toHaveBeenCalled();
        expect(logger.error).not.toHaveBeenCalled();
    };

    describe('POST /upload_server/stats.ashx', () => {
        it('answers a carnage report the way Halo 2 needs and stores the game', async () => {
            const results = build_game_results({
                hopper_identifier: 7,
                hopper_name: 'Team Slayer',
                hopper_ranked: true,
                game_instance: 0xFEDCBA9876543210n,
                variant_name: 'Team Slayer BR',
                game_engine_index: 2,
                map_id: 80,
                scenario_path: 'scenarios\\multi\\lockout\\lockout',
                start_time: 1_100_000_000,
                finish_time: 1_100_000_600,
                players: {
                    0: {
                        xuid: 0x0009000000000001n, name: 'Player One', machine_index: 0, team_index: 0, standing: 0, score: 25,
                        statistics: { 7: 25, 9: 10 }, damage: { 10: [20, 8, 0, 1, 300, 150, 12] }, versus: { 3: [25, 10] },
                    },
                    3: {
                        xuid: 0x0009000000000002n, name: 'Player Two', machine_index: 1, team_index: 1, standing: 1, score: 10,
                        statistics: { 7: 10, 9: 25 }, versus: { 0: [10, 25] },
                    },
                },
                teams: { 0: { standing: 0, score: 25 }, 1: { standing: 1, score: 10 } },
                machines: {
                    0: { identifier: [0, 0x50, 0xF2, 1, 2, 3], machine_id: 0xFA00000000001234n, host: true },
                    1: { identifier: [0, 0x50, 0xF2, 4, 5, 6], machine_id: 0xFA00000000005678n, host: false },
                },
                events: [
                    { type: 'kill', time: 120, killer: 0, dead: 3, killer_position: [1.5, 2.5, 3.5], dead_position: [-4, -5, -6], kill_type: 9 },
                    { type: 'score', time: 300, player: 3, position: [7, 8, 9], weapon_index: 11, subtype: 1 },
                ],
            });

            const response = await send(port, build_halo2_upload_request(
                '/upload_server/stats.ashx', 'application/x-halo2pcr', wrap_webstats_upload(results)));

            expect(response.byteLength).toBeLessThan(512);
            expect(halo2_accepts_upload_response(response)).toBe(true);
            const { status, header_lines, body } = split_response(response);
            expect(status).toBe(200);
            expect(header_lines[header_lines.length - 1]).toBe('Content-Length: 4');
            expect(body.toString()).toBe('DONE');

            await until(() => prisma.calls.some((call) => call.model === 'halo2_game_player_versus'));
            no_warnings();

            const game = created('halo2_game');
            expect(game.game_instance).toBe('18364758544493064720');
            expect(game.hopper_identifier).toBe(7);
            expect(game.hopper_name).toBe('Team Slayer');
            expect(game.game_variant_name).toBe('Team Slayer BR');
            expect(game.map_id).toBe(80);
            expect(game.start_time).toEqual(new Date(1_100_000_000_000));
            expect(game.finish_time).toEqual(new Date(1_100_000_600_000));
            expect(game.teams.createMany.data.map((team: any) => [team.team_index, team.score])).toEqual([[0, 25], [1, 10]]);
            expect(game.machines.createMany.data.map((machine: any) => machine.machine_id)).toEqual(
                ['18014398509481988660', '18014398509482006136']);

            const players = game.players.createMany.data;
            expect(players.map((player: any) => player.player_index)).toEqual([0, 3]);
            expect(players[0]).toMatchObject({
                player_xuid: '2533274790395905', player_name: 'Player One', is_guest: false, team: 0, score: 25, kills: 25, deaths: 10,
            });
            expect(players[1]).toMatchObject({ player_xuid: '2533274790395906', machine_index: 1, team: 1, kills: 10, deaths: 25 });

            expect(game.events.createMany.data).toEqual([
                {
                    event_index: 0, time: 120, event_type: 1, player_index: 0, victim_index: 3, event_subtype: 9,
                    player_position: [1.5, 2.5, 3.5], victim_position: [-4, -5, -6],
                },
                {
                    event_index: 1, time: 300, event_type: 3, player_index: 3, victim_index: -1, event_subtype: 1, weapon_index: 11,
                    player_position: [7, 8, 9], victim_position: [],
                },
            ]);

            const replaced = prisma.calls.find((call) => call.model === 'halo2_game' && call.method === 'deleteMany')?.args.where;
            expect(replaced.game_instance).toBe('18364758544493064720');
            expect(replaced.map_id).toBe(80);

            const weapons = prisma.calls.find((call) => call.model === 'halo2_game_player_weapon')?.args.data;
            expect(weapons).toEqual([{
                game_id: 'halo2_game-id', player_index: 0, damage_type: 10,
                kills: 20, deaths: 8, betrayals: 0, suicides: 1, shots_fired: 300, shots_hit: 150, headshots: 12,
            }]);
            const versus = prisma.calls.find((call) => call.model === 'halo2_game_player_versus')?.args.data;
            expect(versus).toEqual([
                { game_id: 'halo2_game-id', player_index: 0, opponent_index: 3, kills: 25, deaths: 10 },
                { game_id: 'halo2_game-id', player_index: 3, opponent_index: 0, kills: 10, deaths: 25 },
            ]);
        });

        it('stores a campaign level completion', async () => {
            const results = build_campaign_results({
                campaign_id: 1, map_id: 301, scenario_path: 'scenarios\\solo\\03a_oldmombasa\\03a_oldmombasa',
                difficulty: 3, cooperative: false,
                profiles: { 1: { name: 'Chief', gamertag: 'Player One', completed_solo_levels: [801, 801, 301, 105] } },
            });

            const response = await send(port, build_halo2_upload_request(
                '/upload_server/stats.ashx', 'application/x-halo2campaign', wrap_webstats_upload(results)));
            expect(halo2_accepts_upload_response(response)).toBe(true);

            await until(() => !!created('halo2_campaign_report'));
            no_warnings();
            const report = created('halo2_campaign_report');
            expect(report).toMatchObject({ build_number: 9809, campaign_id: 1, map_id: 301, campaign_difficulty: 3, campaign_is_cooperative: false });
            expect(report.players.createMany.data).toHaveLength(1);
            expect(report.players.createMany.data[0]).toMatchObject({
                controller_index: 1, profile_name: 'Chief', last_used_gamertag: 'Player One', completed_solo_levels: [801, 801, 301, 105],
            });
        });

        it('stores a cheater report', async () => {
            const event = build_remote_cheater_event({
                game_instance: 41n, cheater_xuid: 0x0009000000000042n, cheater_name: 'Cheater', machine_id: 0xFA00000000001234n,
                local_players: [{ xuid: 0x0009000000000001n, gamertag: 'Player One' }],
            });

            const response = await send(port, build_halo2_upload_request(
                '/upload_server/stats.ashx', 'application/x-halo2event', wrap_webstats_upload(event)));
            expect(halo2_accepts_upload_response(response)).toBe(true);

            await until(() => !!created('halo2_web_event'));
            no_warnings();
            expect(created('halo2_web_event')).toMatchObject({
                event_type: 'rch2', build_number: '9809', machine_id: '18014398509481988660', game_instance: '41',
                cheating_player_xuid: '2533274790395970', cheating_player_name: 'Cheater',
                local_player_xuids: ['2533274790395905'], local_player_gamertags: ['Player One'],
            });
        });

        it('skips a carnage report that is not one, and still answers', async () => {
            const response = await send(port, build_halo2_upload_request(
                '/upload_server/stats.ashx', 'application/x-halo2pcr', wrap_webstats_upload(Buffer.alloc(0x152F4, 0xCD))));
            expect(halo2_accepts_upload_response(response)).toBe(true);

            await until(() => logger.warn.mock.calls.length > 0);
            expect(logger.warn.mock.calls[0][0]).toContain('unreadable Halo 2 game results');
            expect(prisma.calls).toHaveLength(0);
            logger.warn.mockClear();
        });

        it('skips uploads from any build but 9809', async () => {
            const game = build_game_results({
                build_number: 9808, game_instance: 1n, variant_name: 'Slayer', game_engine_index: 2, map_id: 80,
                scenario_path: 'scenarios\\multi\\lockout\\lockout', start_time: 1_100_000_000, finish_time: 1_100_000_600,
                players: { 0: { xuid: 0x0009000000000001n, name: 'Player One', machine_index: 0, team_index: 0, standing: 0, score: 1 } },
                teams: {}, machines: { 0: { identifier: [0, 0x50, 0xF2, 1, 2, 3], machine_id: 1n, host: true } },
            });
            const campaign = build_campaign_results({
                build_number: 9808, campaign_id: 1, map_id: 301, scenario_path: 'scenarios\\solo\\03a_oldmombasa\\03a_oldmombasa',
                difficulty: 1, cooperative: false, profiles: { 0: { name: 'Chief', gamertag: 'Player One', completed_solo_levels: [0, 0, 0, 0] } },
            });
            const event = build_remote_cheater_event({
                build_number: 9808, game_instance: 41n, cheater_xuid: 0x0009000000000042n, cheater_name: 'Cheater', machine_id: 1n,
                local_players: [{ xuid: 0x0009000000000001n, gamertag: 'Player One' }],
            });

            for (const [content_type, upload, what] of [
                ['application/x-halo2pcr', game, 'game results'],
                ['application/x-halo2campaign', campaign, 'campaign results'],
                ['application/x-halo2event', event, 'web event'],
            ] as const) {
                logger.warn.mockClear();
                const response = await send(port, build_halo2_upload_request('/upload_server/stats.ashx', content_type, wrap_webstats_upload(upload)));
                expect(halo2_accepts_upload_response(response)).toBe(true);

                await until(() => logger.warn.mock.calls.length > 0);
                expect(logger.warn.mock.calls[0][0]).toBe(`[UPLOAD] Received Halo 2 ${what} from unsupported build 9808, skipping.`);
            }
            expect(prisma.calls).toHaveLength(0);
            logger.warn.mockClear();
        });

        it('leaves the reply to the other titles as it was', async () => {
            const response = await send(port, build_halo2_upload_request(
                '/upload_server/stats.ashx', 'application/x-halo3-multi', Buffer.from('not a real report')));
            const { status, header_lines, body } = split_response(response);
            expect(status).toBe(200);
            expect(body.toString()).toBe('DONE');
            expect(header_lines.some((line) => line.startsWith('ETag: '))).toBe(true);
            // Halo 2 would not take this reply: headers follow Content-Length.
            expect(halo2_accepts_upload_response(response)).toBe(false);
        });
    });

    describe('POST /upload_server/upload.ashx', () => {
        it('keeps a Halo 2 debug upload and answers the way Halo 2 needs', async () => {
            const archive = Buffer.from('MDMP pretend crash dump');
            const response = await send(port, build_halo2_upload_request(
                '/upload_server/upload.ashx', 'application/x-halo2upload', archive, {
                    filename: 'Tue_03202007_201428_0050F2010203#crash_file_archive.zip',
                    headers: {
                        digest: '12345', title: 'halo2', build: '02.09.27.09809', systemid: '0050F2010203',
                        sessionid: 'Tue_03202007_201428_0050F2010203', test_option: 'none', insecure_ip: '10.0.0.2', secure_ip: '0.0.0.0',
                    },
                }));

            expect(response.byteLength).toBeLessThan(512);
            expect(halo2_accepts_upload_response(response)).toBe(true);

            await until(() => stored.length > 0);
            expect(stored).toHaveLength(1);
            expect(stored[0].mimetype).toBe('application/x-halo2upload');
            expect(stored[0].originalname).toBe('Tue_03202007_201428_0050F2010203#crash_file_archive.zip');
            expect(stored[0].buffer.equals(archive)).toBe(true);
        });

        describe('data mine archives', () => {
            // A FILETIME counts 100 ns ticks from 1601.
            const FILETIME_2007_03_20_20_15 = (BigInt(Date.UTC(2007, 2, 20, 20, 15, 0)) + 11_644_473_600_000n) * 10_000n;
            const header = (sessionid: string) => ({
                layout: 'halo2' as const, byte_order: 'little' as const, sessionid, title: 'halo2',
                build_string: '02.09.27.09809', build_number: 9809, systemid: '0050F2010203', session_start_date: 0n,
            });
            const network_event = (level: number, text: string) => ({
                kind: 'event' as const,
                record: {
                    priority: level, event_name: text, parameter_signature: '', event_index: -1,
                    game_info: { game_instance: 77n, map: '' }, event_date: FILETIME_2007_03_20_20_15, categories: [], parameters: [],
                },
            });
            const data_file = (sessionid: string, texts: string[]) => Buffer.from(encode_datamine_file({
                encoding: 'utf8', header: header(sessionid), records: texts.map((text) => network_event(3, text)),
            }));
            const upload_archive = (archive: Buffer, name: string) => send(port, build_halo2_upload_request(
                '/upload_server/upload.ashx', 'application/x-halo2upload', archive, { filename: `${SESSION}#${name}` }));
            const events_stored = () => prisma.calls
                .filter((call) => call.model === 'datamine_event' && call.method === 'createMany')
                .flatMap((call) => call.args.data);

            const SESSION = 'Tue_03202007_2014280050F2010203';
            const STALE_SESSION = 'Mon_03192007_0900000050F2010203';
            const archive = () => build_zip([
                { name: `${SESSION}_0.dmd`, data: data_file(SESSION, ['networking:session: first', 'webstats: second']) },
                { name: 'geometry_stabbed.txt_0', data: Buffer.from('not a data file') },
                { name: `${SESSION}_1.dmd`, data: data_file(SESSION, ['no category here']) },
                { name: `${STALE_SESSION}_4.zip`, data: build_zip([{ name: `${STALE_SESSION}_3.dmd`, data: data_file(STALE_SESSION, ['online:stats: stale']) }]) },
            ]);

            beforeEach(() => {
                prisma.datamine_sessions.length = 0;
            });

            it('stores the events of every data file in the archive', async () => {
                expect(halo2_accepts_upload_response(await upload_archive(archive(), `${SESSION}_2.zip`))).toBe(true);

                await until(() => events_stored().length === 4);
                no_warnings();

                expect(prisma.datamine_sessions).toEqual([
                    {
                        id: 'session-0', sessionid: SESSION, build_string: '02.09.27.09809', build_number: 9809,
                        systemid: '0050F2010203', title: 'halo2', session_start_date: new Date('2007-03-20T20:14:28Z'),
                    },
                    {
                        id: 'session-1', sessionid: STALE_SESSION, build_string: '02.09.27.09809', build_number: 9809,
                        systemid: '0050F2010203', title: 'halo2', session_start_date: new Date('2007-03-19T09:00:00Z'),
                    },
                ]);
                expect(events_stored().map((event) => [event.session_id, event.event_index, event.message, event.categories])).toEqual([
                    ['session-0', 0, 'networking:session: first', ['networking', 'session']],
                    ['session-0', 1, 'webstats: second', ['webstats']],
                    ['session-0', 0x100000, 'no category here', []],
                    ['session-1', 3 * 0x100000, 'online:stats: stale', ['online', 'stats']],
                ]);
                expect(events_stored()[0]).toMatchObject({
                    priority: 3, game_instance: '77', map: '', event_date: new Date('2007-03-20T20:15:00Z'),
                });
            });

            it('numbers the events the same when the archive is uploaded again', async () => {
                await upload_archive(archive(), `${SESSION}_2.zip`);
                await until(() => events_stored().length === 4);
                const first = events_stored().map((event) => [event.session_id, event.event_index]);

                prisma.calls.length = 0;
                await upload_archive(archive(), `${SESSION}_2.zip`);
                await until(() => events_stored().length === 4);
                no_warnings();

                expect(prisma.datamine_sessions).toHaveLength(2);
                expect(events_stored().map((event) => [event.session_id, event.event_index])).toEqual(first);
            });

            it('stores nothing from an archive without data files, or from a file that is not an archive', async () => {
                await upload_archive(build_zip([{ name: 'minidump.dmp', data: Buffer.from('MDMP') }]), 'crash_file_archive.zip');
                await upload_archive(Buffer.from('core dump, not a zip'), 'core.bin');
                await until(() => stored.length === 2);
                await new Promise((resolve) => setTimeout(resolve, 200));

                no_warnings();
                expect(prisma.datamine_sessions).toHaveLength(0);
                expect(prisma.calls).toHaveLength(0);
            });

            it('gives up on an archive that does not open', async () => {
                await upload_archive(Buffer.from('PK\x03\x04 cut short'), `${SESSION}_2.zip`);

                await until(() => logger.warn.mock.calls.length > 0);
                expect(logger.warn.mock.calls[0][0]).toContain('Could not open Halo 2 archive');
                expect(prisma.calls).toHaveLength(0);
            });

            it('skips a data file it cannot read and stores the rest', async () => {
                await upload_archive(build_zip([
                    { name: `${SESSION}_0.dmd`, data: Buffer.from('this is not a data mine file') },
                    { name: `${SESSION}_1.dmd`, data: data_file(SESSION, ['networking:session: kept']) },
                ]), `${SESSION}_2.zip`);

                await until(() => events_stored().length === 1);
                expect(events_stored()[0]).toMatchObject({ event_index: 0x100000, message: 'networking:session: kept' });
                expect(logger.error).toHaveBeenCalledTimes(1);
                expect(logger.error.mock.calls[0][0]).toContain(`Could not store Halo 2 data mine file '${SESSION}_0.dmd'`);
                logger.error.mockClear();
            });
        });

        it('keeps every file of a request that carries several', async () => {
            const part = (name: string, body: string) =>
                `--BUNGIEr0x0rz\r\nContent-Disposition: form-data; name="upload"; filename="${name}"\r\nContent-Type: application/x-halo3-upload\r\n\r\n${body}\r\n`;
            const body = Buffer.from(`${part('one.txt', 'first')}${part('two.txt', 'second')}--BUNGIEr0x0rz--\r\n`);
            const request = Buffer.concat([
                Buffer.from(`POST /upload_server/upload.ashx HTTP/1.0\r\nContent-type: multipart/form-data; boundary=BUNGIEr0x0rz\r\nContent-Length: ${body.length}\r\n\r\n`),
                body,
            ]);

            const response = split_response(await send(port, request));
            expect(response.status).toBe(200);
            expect(response.body.toString()).toBe('DONE');

            await until(() => stored.length === 2);
            expect(stored.map((upload) => [upload.originalname, upload.buffer.toString()])).toEqual(
                [['one.txt', 'first'], ['two.txt', 'second']]);
        });

        it('still answers a request with no file', async () => {
            const response = split_response(await send(port, Buffer.from(
                'POST /upload_server/upload.ashx HTTP/1.0\r\nContent-Length: 0\r\n\r\n')));
            expect(response.status).toBe(200);
            expect(response.body.toString()).toBe('DONE');
        });
    });

    describe('GET /storage/title/4d530064', () => {
        /** The checks the game makes on a ban list, returning its entries. */
        function read_banned_list(response: Buffer) {
            const { status, body } = split_response(response);
            expect(status).toBe(200);
            expect(body.readUInt32LE(8)).toBe(body.byteLength);
            expect(body.readUInt32LE(4)).toBe(1);
            expect(body.readUInt32LE(0)).toBe(halo2_crc(body.subarray(4)));
            expect(body.readUInt32BE(16)).toBe(0x60008);
            const data = inflateSync(body.subarray(20));
            expect(data.byteLength).toBe(0x60008);
            return Array.from({ length: data.readInt32LE(4) }, (_, index) => ({
                id: data.readBigUInt64LE(8 + index * 12),
                flags: data.readUInt32LE(16 + index * 12),
            }));
        }

        beforeAll(() => {
            prisma.rows.halo2_banned_player = [
                { player_xuid: decimal(0x0009000000000281n), ban_flags: 2 }, // bucket 1
                { player_xuid: decimal(0x0009000000000001n), ban_flags: 1 }, // bucket 1
                { player_xuid: decimal(0x0009000000000002n), ban_flags: 2 }, // bucket 2
            ];
            prisma.rows.halo2_banned_machine = [
                { machine_id: decimal(0xFA00000000000021n), ban_flags: 2 }, // bucket 1
            ];
        });

        it('builds the banned player list for a bucket', async () => {
            const entries = read_banned_list(await get(port, '/storage/title/4d530064/9809/multiplayer_banned_player_list001.dat'));
            expect(entries).toEqual([
                { id: 0x0009000000000001n, flags: 1 },
                { id: 0x0009000000000281n, flags: 2 },
            ]);
        });

        it('builds an empty list for a bucket with no bans', async () => {
            expect(read_banned_list(await get(port, '/storage/title/4d530064/9809/multiplayer_banned_player_list127.dat'))).toEqual([]);
        });

        it('builds the banned machine list for a bucket', async () => {
            expect(read_banned_list(await get(port, '/storage/title/4d530064/test/multiplayer_banned_machine_list001.dat'))).toEqual(
                [{ id: 0xFA00000000000021n, flags: 2 }]);
        });

        it('answers 404 for buckets and files that do not exist', async () => {
            for (const path of [
                '/storage/title/4d530064/9809/multiplayer_banned_player_list128.dat',
                '/storage/title/4d530064/9809/multiplayer_banned_machine_list032.dat',
                '/storage/title/4d530064/9809/no_such_file.dat',
                '/storage/title/4d530064/9809/..',
                '/storage/title/4d530064/../package.json',
            ]) {
                expect(split_response(await get(port, path)).status).toBe(404);
            }
        });
    });

    describe('HTTP version', () => {
        beforeAll(() => {
            prisma.rows.halo2_bungienet_user = [{ player_xuid: decimal(0x0009000000000001n), role: 7 }];
        });

        const get_1_1 = (path: string) =>
            send(port, Buffer.from(`GET ${path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`));

        it('serves the Halo 2 storage files to HTTP/1.1 clients', async () => {
            const banned = split_response(await get_1_1('/storage/title/4d530064/9809/multiplayer_banned_player_list001.dat'));
            expect(banned.status).toBe(200);
            expect(banned.body.readUInt32LE(8)).toBe(banned.body.byteLength);

            const user = split_response(await get_1_1('/storage/user/4d530064/0009000000000001/bungienet_user.dat'));
            expect(user.status).toBe(200);
            expect(user.body.byteLength).toBe(0x314);
        });

        it('still turns HTTP/1.1 away everywhere else', async () => {
            const file = ['tracked', 'anything.bin'];
            for (const path of [
                `/storage/title/${file.join('/')}`,
                '/storage/title/4d53085b/tracked/12065/default_hoppers/dynamic_pres_hopper_statistics.bin',
                '/storage/user/4d53085b/a/b/c/0009000000000001/user.bin',
                '/upload_server/storage/default/network_configuration_062.bin',
            ]) {
                const { status, body } = split_response(await get_1_1(path));
                expect([path, status, body.byteLength]).toEqual([path, 404, 0]);
            }

            const upload = build_halo2_upload_request('/upload_server/stats.ashx', 'application/x-halo2pcr', Buffer.from('x'));
            const as_1_1 = Buffer.from(upload.toString('latin1').replace('HTTP/1.0', 'HTTP/1.1\r\nHost: localhost\r\nConnection: close'), 'latin1');
            expect(split_response(await send(port, as_1_1)).status).toBe(404);
        });
    });

    describe('static title storage', () => {
        /** Any file the title storage folder holds, as URL path segments, if it holds one. */
        function find_title_storage_file(folder: string[] = []): string[] | null {
            const directory = join(process.cwd(), 'title_storage', ...folder);
            if (!existsSync(directory)) return null;
            const entries = readdirSync(directory, { withFileTypes: true });
            const file = entries.find((entry) => entry.isFile());
            if (file) return [...folder, file.name];
            for (const entry of entries.filter((entry) => entry.isDirectory())) {
                const found = find_title_storage_file([...folder, entry.name]);
                if (found) return found;
            }
            return null;
        }

        it('still serves the files inside it', async () => {
            const file = find_title_storage_file();
            if (!file) return;
            const { status, body } = split_response(await get(port, `/storage/title/${file.map(encodeURIComponent).join('/')}`));
            expect(status).toBe(200);
            expect(body.equals(readFileSync(join(process.cwd(), 'title_storage', ...file)))).toBe(true);
        });

        it('does not serve files from outside the title storage folder', async () => {
            for (const path of [
                '/storage/title/../package.json',
                '/storage/title/..%2fpackage.json',
                '/storage/title/tracked/..%5C..%5Cpackage.json',
                '/upload_server/storage/default/../../../../package.json',
                '/upload_server/storage/default/..%2f..%2f..%2f..%2fpackage.json',
            ]) {
                const { status, body } = split_response(await get(port, path));
                expect([path, status, body.includes('sunrise-webserver')]).toEqual([path, 404, false]);
            }
        });
    });

    describe('GET /storage/user/4d530064/:xuid/bungienet_user.dat', () => {
        beforeAll(() => {
            prisma.rows.halo2_bungienet_user = [{ player_xuid: decimal(0x0009000000000001n), role: 7 }];
        });

        it('builds the file for a player with a role', async () => {
            const { status, body } = split_response(await get(port, '/storage/user/4d530064/0009000000000001/bungienet_user.dat'));
            expect(status).toBe(200);
            expect(body.byteLength).toBe(0x314);
            expect(body.readUInt32LE(0)).toBe(halo2_crc(body.subarray(4)));
            expect(body.readInt32LE(16)).toBe(7);
        });

        it('answers 404 for a player without one', async () => {
            expect(split_response(await get(port, '/storage/user/4d530064/0009000000000002/bungienet_user.dat')).status).toBe(404);
        });
    });
});
