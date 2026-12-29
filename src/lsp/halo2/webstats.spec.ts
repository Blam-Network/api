import {
    build_campaign_results,
    build_game_results,
    build_local_cheater_event,
    build_remote_cheater_event,
    type fixture_game,
} from '../../../test/halo2/fixtures';
import { k_game_results_statistic } from './constants';
import { read_halo2_campaign_results, read_halo2_game_results, read_halo2_web_event } from './webstats';

const GAME: fixture_game = {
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
            xuid: 0x0009000000000001n,
            name: 'Player One',
            machine_index: 0,
            team_index: 0,
            standing: 0,
            score: 25,
            statistics: { [k_game_results_statistic.kills]: 25, [k_game_results_statistic.deaths]: 10, [k_game_results_statistic.territories_lost]: 3 },
            medals: { 0: 4, 31: 1 },
            damage: { 10: [20, 8, 0, 1, 300, 150, 12], 44: [1, 0, 0, 0, 0, 0, 0] },
            versus: { 3: [25, 10] },
            squad_nonce: [1, 2, 3, 4, 5, 6, 7, 8],
        },
        3: {
            xuid: 0x0009000000000002n,
            user_flags: 1,
            name: 'Player Two(1)',
            machine_index: 1,
            team_index: 1,
            standing: 1,
            score: 10,
            statistics: { [k_game_results_statistic.kills]: 10, [k_game_results_statistic.deaths]: 25 },
            versus: { 0: [10, 25] },
        },
    },
    teams: {
        0: { standing: 0, score: 25, statistics: { [k_game_results_statistic.kills]: 25 } },
        1: { standing: 1, score: 10 },
    },
    machines: {
        0: { identifier: [0, 0x50, 0xF2, 1, 2, 3], machine_id: 0xFA00000000001234n, host: true, bandwidth_events: [1, 2, 3, 4, 5] },
        1: { identifier: [0, 0x50, 0xF2, 4, 5, 6], machine_id: 0xFA00000000005678n, host: false },
    },
    events: [
        { type: 'kill', time: 120, killer: 0, dead: 3, killer_position: [1.5, 2.5, 3.5], dead_position: [-4, -5, -6], kill_type: 9 },
        { type: 'score', time: 300, player: 3, position: [7, 8, 9], weapon_index: 11, subtype: 1 },
    ],
};

describe('read_halo2_game_results', () => {
    const read = read_halo2_game_results(build_game_results(GAME));
    if (!read.ok) throw new Error(read.error);
    const results = read.value;

    it('reads the game description', () => {
        expect(results.version).toBe(6);
        expect(results.build_number).toBe(9809);
        expect(results.hopper_identifier).toBe(7);
        expect(results.hopper_names).toHaveLength(9);
        expect(results.hopper_names[0]).toBe('Team Slayer');
        expect(results.hopper_ranked).toBe(true);
        expect(results.game_instance).toBe(0xFEDCBA9876543210n);
        expect(results.game_variant).toEqual({
            name: 'Team Slayer BR',
            game_engine_index: 2,
            round_setting: 1,
            score_to_win_round: 50,
            round_time_limit: 720,
            maximum_players: 16,
            respawn_time: 5,
            weapon_set: 2,
            starting_equipment_primary: 3,
            starting_equipment_secondary: -1,
        });
        expect(results.map_id).toBe(80);
        expect(results.scenario_path).toBe('scenarios\\multi\\lockout\\lockout');
        expect(results.started).toBe(true);
        expect(results.start_time).toBe(1_100_000_000);
        expect(results.finished).toBe(true);
        expect(results.finish_time).toBe(1_100_000_600);
    });

    it('reads the players that exist', () => {
        expect(results.players.map((player) => player.exists)).toEqual(
            [true, false, false, true, ...Array(12).fill(false)]);

        const [one, , , two] = results.players;
        expect(one.identifier.xuid).toBe(0x0009000000000001n);
        expect(one.identifier.is_guest).toBe(false);
        expect(one.configuration.name).toBe('Player One');
        expect(one.configuration.appearance.change_colors).toEqual([1, 2, 3, 4]);
        expect(one.configuration.appearance.foreground_emblem_index).toBe(12);
        expect(one.configuration.clan_name).toBe('clan');
        expect(one.configuration.displayed_skill).toBe(17);
        expect(one.configuration.hopper_experience).toBe(2100);
        expect(one.score).toBe(25);

        expect(two.identifier.xuid).toBe(0x0009000000000002n);
        expect(two.identifier.is_guest).toBe(true);
        expect(two.configuration.name).toBe('Player Two(1)');
        expect(two.machine_index).toBe(1);
        expect(two.configuration.team_index).toBe(1);
        expect(two.standing).toBe(1);
    });

    it('reads statistics, medals, damage and versus', () => {
        const one = results.statistics.player[0];
        expect(one.statistics).toHaveLength(45);
        expect(one.statistics[k_game_results_statistic.kills]).toBe(25);
        expect(one.statistics[k_game_results_statistic.deaths]).toBe(10);
        expect(one.statistics[k_game_results_statistic.territories_lost]).toBe(3);
        expect(one.medals).toHaveLength(32);
        expect(one.medals[0]).toBe(4);
        expect(one.medals[31]).toBe(1);

        expect(one.damage).toHaveLength(45);
        expect(one.damage[10]).toEqual({ valid: true, statistics: [20, 8, 0, 1, 300, 150, 12] });
        expect(one.damage[44]).toEqual({ valid: true, statistics: [1, 0, 0, 0, 0, 0, 0] });
        expect(one.damage[11].valid).toBe(false);

        expect(results.statistics.player_vs_player[0][3]).toEqual({ kills: 25, deaths: 10 });
        expect(results.statistics.player_vs_player[3][0]).toEqual({ kills: 10, deaths: 25 });
        expect(results.statistics.team[0][k_game_results_statistic.kills]).toBe(25);
    });

    it('reads teams, machines and events', () => {
        expect(results.teams.filter((team) => team.exists)).toHaveLength(2);
        expect(results.teams[1].score).toBe(10);

        expect(results.machines.filter((machine) => machine.exists)).toHaveLength(2);
        expect([...results.machines[0].identifier]).toEqual([0, 0x50, 0xF2, 1, 2, 3]);
        expect(results.machines[0].host).toBe(true);
        expect(results.machine_ids[1]).toBe(0xFA00000000005678n);
        expect(results.machine_bandwidth_event_counters[0]).toEqual([1, 2, 3, 4, 5]);
        expect([...results.player_squad_nonces[0]]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

        const [kill, score, none] = results.events;
        expect(kill.type).toBe(1);
        expect(kill.time).toBe(120);
        expect(kill.player_references).toEqual([0, 3]);
        expect(kill.kill).toEqual({
            killer_position: { x: 1.5, y: 2.5, z: 3.5 },
            dead_position: { x: -4, y: -5, z: -6 },
            kill_type: 9,
        });
        expect(score.type).toBe(3);
        expect(score.time).toBe(300);
        expect(score.carry_or_score).toEqual({ position: { x: 7, y: 8, z: 9 }, weapon_index: 11, type: 1 });
        expect(none.type).toBe(0);
    });

    it('rejects other versions, short files and broken signatures', () => {
        expect(read_halo2_game_results(build_game_results({ ...GAME, version: 5 })).ok).toBe(false);
        expect(read_halo2_game_results(build_game_results(GAME).subarray(0, 0x152F0)).ok).toBe(false);

        const broken = build_game_results(GAME);
        broken[0x150B8] ^= 0xFF;
        const result = read_halo2_game_results(broken);
        expect(result.ok).toBe(false);
        expect(!result.ok && result.error).toContain("'egrs'");
    });
});

describe('read_halo2_campaign_results', () => {
    it('reads a level completion', () => {
        const read = read_halo2_campaign_results(build_campaign_results({
            campaign_id: 1,
            map_id: 301,
            scenario_path: 'scenarios\\solo\\03a_oldmombasa\\03a_oldmombasa',
            difficulty: 3,
            cooperative: true,
            profiles: {
                0: { name: 'Chief', gamertag: 'Player One', completed_solo_levels: [801, 801, 301, 105] },
                2: { name: 'Guest', gamertag: '', completed_solo_levels: [0, 0, 0, 0] },
            },
        }));
        if (!read.ok) throw new Error(read.error);

        expect(read.value.build_number).toBe(9809);
        expect(read.value.campaign_id).toBe(1);
        expect(read.value.map_id).toBe(301);
        expect(read.value.scenario_path).toBe('scenarios\\solo\\03a_oldmombasa\\03a_oldmombasa');
        expect(read.value.campaign_difficulty).toBe(3);
        expect(read.value.campaign_is_cooperative).toBe(true);
        expect(read.value.player_profiles.map((profile) => profile.name)).toEqual(['Chief', '', 'Guest', '']);
        expect(read.value.player_profiles[0]).toEqual({
            name: 'Chief',
            last_used_gamertag: 'Player One',
            completed_solo_levels: [801, 801, 301, 105],
            controller_settings: { flags: 9, button_preset: 1, joystick_preset: 2, look_sensitivity: 3 },
            appearance: {
                change_colors: [4, 5, 6, 7],
                character_type: 0,
                foreground_emblem_index: 8,
                background_emblem_index: 9,
                emblem_flags: 0,
            },
        });
    });

    it('rejects a truncated file', () => {
        expect(read_halo2_campaign_results(new Uint8Array(100)).ok).toBe(false);
    });
});

describe('read_halo2_web_event', () => {
    it('reads a remote cheater report', () => {
        const read = read_halo2_web_event(build_remote_cheater_event({
            game_instance: 41n,
            cheater_xuid: 0x0009000000000042n,
            cheater_name: 'Cheater',
            machine_id: 0xFA00000000001234n,
            local_players: [{ xuid: 0x0009000000000001n, gamertag: 'Player One' }],
        }));
        if (!read.ok) throw new Error(read.error);

        expect(read.value.event_type).toBe('rch2');
        expect(read.value.build_number).toBe(9809);
        expect(read.value.payload).toHaveLength(0x208);
        expect(read.value.local_cheater).toBeNull();
        expect(read.value.remote_cheater?.game_instance).toBe(41n);
        expect(read.value.remote_cheater?.cheating_player_xuid.xuid).toBe(0x0009000000000042n);
        expect(read.value.remote_cheater?.cheating_player_display_name).toBe('Cheater');
        expect(read.value.remote_cheater?.machine_id).toBe(0xFA00000000001234n);
        expect(read.value.remote_cheater?.local_players.map((player) => player.gamertag)).toEqual(['Player One']);
    });

    it('reads a local cheater report', () => {
        const read = read_halo2_web_event(build_local_cheater_event({
            context: 'I am a test buffer.',
            machine_id: 7n,
            local_players: [
                { xuid: 0x0009000000000001n, gamertag: 'Player One' },
                { xuid: 0x0009000000000002n, gamertag: 'Player Two' },
            ],
        }));
        if (!read.ok) throw new Error(read.error);

        expect(read.value.event_type).toBe('lch2');
        expect(read.value.remote_cheater).toBeNull();
        expect(read.value.local_cheater?.machine_id).toBe(7n);
        expect(read.value.local_cheater?.local_players.map((player) => player.xuid.xuid)).toEqual(
            [0x0009000000000001n, 0x0009000000000002n]);
        expect(Buffer.from(read.value.local_cheater!.context).toString('latin1').replace(/\0+$/, '')).toBe('I am a test buffer.');
    });
});
