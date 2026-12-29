import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "src/db/prisma.service";
import ILogger, { ILoggerSymbol } from "src/ILogger";
import { CompressionService } from "../services/compression.service";
import {
    HALO2_BUILD_NUMBER,
    k_game_results_damage_statistic,
    k_game_results_event_type,
    k_game_results_statistic,
} from "./constants";
import {
    counted,
    type halo2_campaign_results,
    type halo2_game_results,
    type halo2_web_event,
    read_halo2_campaign_results,
    read_halo2_game_results,
    read_halo2_web_event,
    xuid_is_guest,
} from "./webstats";
import { s_xuid } from "./v02_09_27_09809";

// Online players are named by their gamertag; a guest's carries its number in brackets.
const VALID_PLAYER_NAME_REGEX = /^[a-zA-Z0-9 ,\(\)]{1,32}$/;

const ONE_DAY_IN_MS = 24 * 60 * 60 * 1000;
const INT32_MAX = 0x7FFFFFFF;

const fromUnixSeconds = (seconds: number) => new Date(seconds * 1000);

const finite = (value: number) => (Number.isFinite(value) ? value : 0);

const point = (position: { x: number; y: number; z: number }) => [finite(position.x), finite(position.y), finite(position.z)];

@Injectable()
export class Halo2CarnageReportService {
    constructor(
        @Inject(ILoggerSymbol) private readonly logger: ILogger,
        private readonly prisma: PrismaService,
        private readonly compressionService: CompressionService,
    ) {}

    /** Other builds lay these uploads out differently, or may; none of them is read. */
    private isSupportedBuild = (build_number: number, what: string) => {
        if (build_number !== HALO2_BUILD_NUMBER) {
            this.logger.warn(`[UPLOAD] Received Halo 2 ${what} from unsupported build ${build_number}, skipping.`);
            return false;
        }
        return true;
    }

    /** Uploads are always compressed; anything that does not inflate is not from the game. */
    private inflate = (upload: Express.Multer.File, what: string): Uint8Array | null => {
        try {
            return this.compressionService.inflate(upload);
        } catch (error) {
            this.logger.warn(`[UPLOAD] Received Halo 2 ${what} that did not decompress, skipping: ${error}`);
            return null;
        }
    }

    public handleGameResultsUpload = async (upload: Express.Multer.File) => {
        const buffer = this.inflate(upload, 'game results');
        if (!buffer) {
            return;
        }

        const read = read_halo2_game_results(buffer);
        if (!read.ok) {
            this.logger.warn(`[UPLOAD] Received unreadable Halo 2 game results, skipping: ${read.error}`);
            return;
        }

        const results = read.value;
        if (!this.isSupportedBuild(results.build_number, 'game results')) {
            return;
        }

        const invalidPlayer = results.players
            .filter(player => player.exists)
            .find(player => !VALID_PLAYER_NAME_REGEX.test(player.configuration.name));
        if (invalidPlayer) {
            this.logger.warn(`[UPLOAD] Received Halo 2 game results with an invalid player name, skipping.`);
            return;
        }

        await this.storeGameResults(results);
    }

    public storeGameResults = async (results: halo2_game_results) => {
        const startTime = fromUnixSeconds(results.start_time);
        const players = results.players
            .map((player, player_index) => ({ player, player_index }))
            .filter(({ player }) => player.exists);
        const playerExists = (player_index: number) => results.players[player_index]?.exists === true;

        const gameId = await this.prisma.$transaction(async (tx) => {
            // A host that migrated in uploads the same game again; keep the latest copy.
            await tx.halo2_game.deleteMany({
                where: {
                    game_instance: results.game_instance.toString(),
                    map_id: results.map_id,
                    start_time: {
                        gte: new Date(startTime.getTime() - ONE_DAY_IN_MS),
                        lte: new Date(startTime.getTime() + ONE_DAY_IN_MS),
                    },
                },
            });

            const { id } = await tx.halo2_game.create({
                data: {
                    game_instance: results.game_instance.toString(),
                    build_number: results.build_number,
                    hopper_identifier: results.hopper_identifier >= 0 ? results.hopper_identifier : null,
                    hopper_name: results.hopper_identifier >= 0 ? results.hopper_name[0] : null,
                    hopper_ranked: results.hopper_ranked,
                    hopper_team_based: results.hopper_team_based,
                    hopper_clan_based: results.hopper_clan_based,
                    game_variant_name: results.game_variant.name,
                    game_engine: results.game_variant.game_engine_index,
                    round_setting: results.game_variant.universal_variant.round_setting,
                    score_to_win_round: results.game_variant.universal_variant.score_to_win_round,
                    round_time_limit: results.game_variant.universal_variant.round_time_limit,
                    maximum_players: results.game_variant.universal_variant.maximum_players,
                    respawn_time: results.game_variant.universal_variant.respawn_time,
                    weapon_set: results.game_variant.universal_variant.weapon_set,
                    starting_equipment_primary: results.game_variant.universal_variant.starting_equipment_primary,
                    starting_equipment_secondary: results.game_variant.universal_variant.starting_equipment_secondary,
                    map_id: results.map_id,
                    scenario_path: results.scenario_path,
                    started: results.started,
                    start_time: startTime,
                    finished: results.finished,
                    finish_time: fromUnixSeconds(results.finish_time),
                    migrated_to_group: results.migrated_to_group,
                    migrated_solo: results.migrated_solo,
                    simulation_aborted: results.simulation_aborted,
                    teams: {
                        createMany: {
                            data: results.teams
                                .map((team, team_index) => ({ team, team_index }))
                                .filter(({ team }) => team.exists)
                                .map(({ team, team_index }) => ({
                                    team_index,
                                    standing: team.standing,
                                    score: team.score,
                                    clan_skill_level: team.clan_skill_level,
                                    clan_experience: team.clan_experience,
                                    clan_identifier: team.clan_identifier,
                                    statistics: counted(
                                        results.statistics.team[team_index].statistics,
                                        results.statistics.team[team_index].statistic_count,
                                    ),
                                })),
                        },
                    },
                    machines: {
                        createMany: {
                            data: results.machines
                                .map((machine, machine_index) => ({ machine, machine_index }))
                                .filter(({ machine }) => machine.exists)
                                .map(({ machine, machine_index }) => ({
                                    machine_index,
                                    machine_identifier: machine.identifier,
                                    machine_id: results.machine_ids[machine_index].toString(),
                                    connected_to_host: machine.connected_to_host,
                                    host: machine.host,
                                    initial_host: machine.initial_host,
                                    voluntary_quit: machine.voluntary_quit,
                                    bandwidth_events: results.machine_bandwidth_event_counters[machine_index].counters,
                                })),
                        },
                    },
                    players: {
                        createMany: {
                            data: players.map(({ player, player_index }) => {
                                const { configuration } = player;
                                const player_statistics = results.statistics.player[player_index];
                                const statistics = counted(player_statistics.statistics, player_statistics.statistic_count);
                                const medals = counted(player_statistics.medals, player_statistics.medal_count);
                                const statistic = (index: number) => statistics[index] ?? 0;
                                return {
                                    player_index,
                                    machine_index: player.machine_index,
                                    player_xuid: player.identifier.userid.toString(),
                                    player_identifier: s_xuid.write(player.identifier, 'little'),
                                    is_guest: xuid_is_guest(player.identifier),
                                    player_name: configuration.name,
                                    change_colors: configuration.appearance.colors,
                                    character_type: configuration.appearance.character_type,
                                    foreground_emblem: configuration.appearance.foreground_emblem_index,
                                    background_emblem: configuration.appearance.background_emblem_index,
                                    emblem_flags: configuration.appearance.emblem_flags,
                                    clan_name: configuration.clan_name,
                                    clan_identifier: configuration.clan_identifier,
                                    team: configuration.team_index,
                                    handicap_level: configuration.handicap_level,
                                    displayed_skill: configuration.displayed_skill,
                                    overall_skill: configuration.overall_skill,
                                    is_griefer: configuration.is_griefer !== 0,
                                    bungienet_user_role: configuration.bungienet_user_role,
                                    hopper: configuration.hopper,
                                    hopper_adjusted_skill_level: configuration.hopper_adjusted_skill_level,
                                    hopper_skill_level: configuration.hopper_skill_level,
                                    hopper_experience: configuration.hopper_experience,
                                    standing: player.standing,
                                    score: player.score,
                                    squad_nonce: results.player_squad_nonces[player_index],
                                    kills: statistic(k_game_results_statistic.kills),
                                    deaths: statistic(k_game_results_statistic.deaths),
                                    assists: statistic(k_game_results_statistic.assists),
                                    betrayals: statistic(k_game_results_statistic.betrayals),
                                    suicides: statistic(k_game_results_statistic.suicides),
                                    most_kills_in_a_row: statistic(k_game_results_statistic.most_kills_in_a_row),
                                    seconds_alive: statistic(k_game_results_statistic.seconds_alive),
                                    statistics,
                                    medals,
                                };
                            }),
                        },
                    },
                    events: {
                        createMany: {
                            data: results.events.events
                                .filter(event => event.type === k_game_results_event_type.kill
                                    || event.type === k_game_results_event_type.carry
                                    || event.type === k_game_results_event_type.score)
                                .map((event, event_index) => {
                                    const common = {
                                        event_index,
                                        time: Math.min(event.time, INT32_MAX),
                                        event_type: event.type,
                                        player_index: event.player_references[0],
                                    };
                                    if (event.type === k_game_results_event_type.kill) {
                                        const kill = event.data.kill!;
                                        return {
                                            ...common,
                                            victim_index: event.player_references[1],
                                            event_subtype: kill.kill_type,
                                            player_position: point(kill.killer_position),
                                            victim_position: point(kill.dead_position),
                                        };
                                    }
                                    // A carry and a score are laid out alike.
                                    const score = event.data.score!;
                                    return {
                                        ...common,
                                        victim_index: -1,
                                        event_subtype: score.type,
                                        weapon_index: score.weapon_index,
                                        player_position: point(score.position),
                                        victim_position: [],
                                    };
                                }),
                        },
                    },
                },
                select: { id: true },
            });

            await tx.halo2_game_player_weapon.createMany({
                data: players.flatMap(({ player_index }) =>
                    counted(results.statistics.player[player_index].damage, results.statistics.player[player_index].damage_count)
                        .map((damage, damage_type) => ({ damage, damage_type }))
                        .filter(({ damage }) => damage.valid)
                        .map(({ damage, damage_type }) => ({
                            game_id: id,
                            player_index,
                            damage_type,
                            kills: damage.statistics[k_game_results_damage_statistic.kills],
                            deaths: damage.statistics[k_game_results_damage_statistic.deaths],
                            betrayals: damage.statistics[k_game_results_damage_statistic.betrayals],
                            suicides: damage.statistics[k_game_results_damage_statistic.suicides],
                            shots_fired: damage.statistics[k_game_results_damage_statistic.shots_fired],
                            shots_hit: damage.statistics[k_game_results_damage_statistic.shots_hit],
                            headshots: damage.statistics[k_game_results_damage_statistic.headshots],
                        }))),
            });

            await tx.halo2_game_player_versus.createMany({
                data: players.flatMap(({ player_index }) =>
                    results.statistics.player_vs_player[player_index]
                        .map(({ statistics: [kills, deaths] }, opponent_index) => ({ versus: { kills, deaths }, opponent_index }))
                        .filter(({ versus, opponent_index }) =>
                            playerExists(opponent_index) && (versus.kills > 0 || versus.deaths > 0))
                        .map(({ versus, opponent_index }) => ({
                            game_id: id,
                            player_index,
                            opponent_index,
                            kills: versus.kills,
                            deaths: versus.deaths,
                        }))),
            });

            return id;
        }, { timeout: 15_000 });

        this.logger.debug(`[UPLOAD] Received Halo 2 game results: ${results.game_variant.name} on ${results.scenario_path} (${gameId})`);
        return gameId;
    }

    public handleCampaignUpload = async (upload: Express.Multer.File) => {
        const buffer = this.inflate(upload, 'campaign results');
        if (!buffer) {
            return;
        }

        const read = read_halo2_campaign_results(buffer);
        if (!read.ok) {
            this.logger.warn(`[UPLOAD] Received unreadable Halo 2 campaign results, skipping: ${read.error}`);
            return;
        }

        if (!this.isSupportedBuild(read.value.build_number, 'campaign results')) {
            return;
        }

        await this.storeCampaignResults(read.value);
    }

    public storeCampaignResults = async (results: halo2_campaign_results) => {
        const { id } = await this.prisma.halo2_campaign_report.create({
            data: {
                build_number: results.build_number,
                campaign_id: results.campaign_id,
                map_id: results.map_id,
                scenario_path: results.scenario_path,
                campaign_difficulty: results.campaign_difficulty,
                campaign_is_cooperative: results.campaign_is_cooperative,
                players: {
                    createMany: {
                        data: results.player_profiles
                            .map((profile, controller_index) => ({ profile, controller_index }))
                            // A controller with no profile signed in is sent as zeroes.
                            .filter(({ profile }) => profile.name !== '' || profile.last_used_gamertag !== '')
                            .map(({ profile, controller_index }) => ({
                                controller_index,
                                profile_name: profile.name,
                                last_used_gamertag: profile.last_used_gamertag,
                                completed_solo_levels: profile.completed_solo_levels,
                                controller_flags: profile.controller_settings.flags.toString(),
                                button_preset: profile.controller_settings.button_preset,
                                joystick_preset: profile.controller_settings.joystick_preset,
                                look_sensitivity: profile.controller_settings.look_sensitivity,
                                change_colors: profile.appearance.colors,
                                character_type: profile.appearance.character_type,
                                foreground_emblem: profile.appearance.foreground_emblem_index,
                                background_emblem: profile.appearance.background_emblem_index,
                                emblem_flags: profile.appearance.emblem_flags,
                            })),
                    },
                },
            },
            select: { id: true },
        });

        this.logger.debug(`[UPLOAD] Received Halo 2 campaign results: ${results.scenario_path} (${id})`);
        return id;
    }

    public handleWebEventUpload = async (upload: Express.Multer.File) => {
        const buffer = this.inflate(upload, 'web event');
        if (!buffer) {
            return;
        }

        const read = read_halo2_web_event(buffer);
        if (!read.ok) {
            this.logger.warn(`[UPLOAD] Received unreadable Halo 2 web event, skipping: ${read.error}`);
            return;
        }

        if (!this.isSupportedBuild(read.value.build_number, 'web event')) {
            return;
        }

        await this.storeWebEvent(read.value);
    }

    public storeWebEvent = async (event: halo2_web_event) => {
        const report = event.local_cheater ?? event.remote_cheater;
        // Unused controller slots are zeroes.
        const localPlayers = report?.local_players.filter(player => player.xuid.userid !== 0n) ?? [];
        const { id } = await this.prisma.halo2_web_event.create({
            data: {
                build_number: event.build_number.toString(),
                event_type: event.event_type.replace(/[^\x20-\x7E]/g, '?'),
                event_version: event.version,
                payload_version: event.payload_version,
                payload: event.payload,
                machine_id: report?.machine_id.toString(),
                game_instance: event.remote_cheater?.game_instance.toString(),
                cheating_player_xuid: event.remote_cheater?.cheating_player_xuid.userid.toString(),
                cheating_player_name: event.remote_cheater?.cheating_player_display_name,
                local_player_xuids: localPlayers.map(player => player.xuid.userid.toString()),
                local_player_gamertags: localPlayers.map(player => player.gamertag),
            },
            select: { id: true },
        });

        this.logger.log(`[UPLOAD] Received Halo 2 '${event.event_type}' web event (${id})`);
        return id;
    }
}
