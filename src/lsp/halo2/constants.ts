/** Halo 2's title ID, as title and user storage paths spell it. */
export const HALO2_TITLE_ID_HEX = '4d530064';

/** The only build whose uploads are read: 02.09.27.09809, the last Xbox title update. */
export const HALO2_BUILD_NUMBER = 9809;

export const HALO2_UPLOAD_MIME_PREFIX = 'application/x-halo2';

export const HALO2_UPLOAD_MIME_TYPES = {
    /** Post-game carnage report (`s_lsp_game_results`). */
    PCR: 'application/x-halo2pcr',
    /** Campaign level completed (`s_lsp_campaign_level_complete_results`). */
    CAMPAIGN: 'application/x-halo2campaign',
    /** Cheater reports (`s_network_web_event`). */
    EVENT: 'application/x-halo2event',
    /** Crash archives, core dumps and data mine archives sent to the debug server. */
    UPLOAD: 'application/x-halo2upload',
} as const;

export const isHalo2UploadMime = (mimetype: string | undefined) =>
    !!mimetype && mimetype.startsWith(HALO2_UPLOAD_MIME_PREFIX);

/** `e_game_results_statistic`: the index of each value in a player's or team's `statistics`. */
export const k_game_results_statistic = {
    games_played: 0,
    games_quit: 1,
    games_disconnected: 2,
    games_completed: 3,
    games_won: 4,
    games_tied: 5,
    rounds_won: 6,
    kills: 7,
    assists: 8,
    deaths: 9,
    betrayals: 10,
    suicides: 11,
    most_kills_in_a_row: 12,
    seconds_alive: 13,
    ctf_flag_scores: 14,
    ctf_flag_grabs: 15,
    ctf_flag_carrier_kills: 16,
    ctf_flag_returns: 17,
    ctf_bomb_scores: 18,
    ctf_bomb_plants: 19,
    ctf_bomb_carrier_kills: 20,
    ctf_bomb_grabs: 21,
    ctf_bomb_returns: 22,
    oddball_time_with_ball: 23,
    oddball_kills_as_carrier: 25,
    oddball_ball_carrier_kills: 26,
    king_kills_from_hill: 27,
    king_kills_to_hill: 28,
    juggernaut_kills: 38,
    juggernaut_kills_as_juggernaut: 39,
    juggernaut_total_control_time: 40,
    territories_taken: 43,
    territories_lost: 44,
} as const;

/** `e_game_results_damage_statistic`: the order of the values kept for each tracked damage type. */
export const k_game_results_damage_statistic = {
    kills: 0,
    deaths: 1,
    betrayals: 2,
    suicides: 3,
    shots_fired: 4,
    shots_hit: 5,
    headshots: 6,
} as const;

export const k_game_results_damage_statistic_count = 7;

/** `e_game_results_event_type` */
export const k_game_results_event_type = {
    none: 0,
    kill: 1,
    carry: 2,
    score: 3,
} as const;

/** `e_bungienet_user`: what `bungienet_user.dat` tells the game about a player. */
export const k_bungienet_user = {
    unknown: 0,
    none: 1,
    cheater: 4,
    super_user: 7,
} as const;

export const k_bungienet_user_count = 8;

/** Bit 1 of a banned player's or machine's flags: "permanently suspended". Any flag set bans. */
export const k_banned_player_permanently_suspended_flag = 1 << 1;

export const k_banned_player_bucket_count = 128;
export const k_banned_machine_bucket_count = 32;
