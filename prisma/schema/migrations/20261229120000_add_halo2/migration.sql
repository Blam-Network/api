-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "halo2";

-- CreateTable
CREATE TABLE "halo2"."game" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "game_instance" DECIMAL(20,0) NOT NULL,
    "build_number" INTEGER NOT NULL,
    "uploaded_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hopper_identifier" INTEGER,
    "hopper_name" VARCHAR(16),
    "hopper_ranked" BOOLEAN NOT NULL,
    "hopper_team_based" BOOLEAN NOT NULL,
    "hopper_clan_based" BOOLEAN NOT NULL,
    "game_variant_name" VARCHAR(32) NOT NULL,
    "game_engine" SMALLINT NOT NULL,
    "round_setting" INTEGER NOT NULL,
    "score_to_win_round" INTEGER NOT NULL,
    "round_time_limit" INTEGER NOT NULL,
    "maximum_players" INTEGER NOT NULL,
    "respawn_time" INTEGER NOT NULL,
    "weapon_set" SMALLINT NOT NULL,
    "starting_equipment_primary" SMALLINT NOT NULL,
    "starting_equipment_secondary" SMALLINT NOT NULL,
    "map_id" INTEGER NOT NULL,
    "scenario_path" VARCHAR(260) NOT NULL,
    "started" BOOLEAN NOT NULL,
    "start_time" TIMESTAMP(6) NOT NULL,
    "finished" BOOLEAN NOT NULL,
    "finish_time" TIMESTAMP(6) NOT NULL,
    "migrated_to_group" BOOLEAN NOT NULL,
    "migrated_solo" BOOLEAN NOT NULL,
    "simulation_aborted" BOOLEAN NOT NULL,

    CONSTRAINT "game_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "halo2"."game_team" (
    "game_id" UUID NOT NULL,
    "team_index" SMALLINT NOT NULL,
    "standing" SMALLINT NOT NULL,
    "score" INTEGER NOT NULL,
    "clan_skill_level" SMALLINT NOT NULL,
    "clan_experience" INTEGER NOT NULL,
    "clan_identifier" BYTEA NOT NULL,
    "statistics" INTEGER[],

    CONSTRAINT "game_team_pkey" PRIMARY KEY ("game_id","team_index")
);

-- CreateTable
CREATE TABLE "halo2"."game_player" (
    "game_id" UUID NOT NULL,
    "player_index" SMALLINT NOT NULL,
    "machine_index" SMALLINT NOT NULL,
    "player_xuid" DECIMAL(20,0) NOT NULL,
    "player_identifier" BYTEA NOT NULL,
    "is_guest" BOOLEAN NOT NULL,
    "player_name" VARCHAR(32) NOT NULL,
    "change_colors" INTEGER[],
    "character_type" SMALLINT NOT NULL,
    "foreground_emblem" SMALLINT NOT NULL,
    "background_emblem" SMALLINT NOT NULL,
    "emblem_flags" SMALLINT NOT NULL,
    "clan_name" VARCHAR(16) NOT NULL,
    "clan_identifier" BYTEA NOT NULL,
    "team" SMALLINT NOT NULL,
    "handicap_level" SMALLINT NOT NULL,
    "displayed_skill" SMALLINT NOT NULL,
    "overall_skill" SMALLINT NOT NULL,
    "is_griefer" BOOLEAN NOT NULL,
    "bungienet_user_role" SMALLINT NOT NULL,
    "hopper" INTEGER NOT NULL,
    "hopper_adjusted_skill_level" SMALLINT NOT NULL,
    "hopper_skill_level" SMALLINT NOT NULL,
    "hopper_experience" INTEGER NOT NULL,
    "standing" SMALLINT NOT NULL,
    "score" INTEGER NOT NULL,
    "squad_nonce" BYTEA NOT NULL,
    "kills" INTEGER NOT NULL,
    "deaths" INTEGER NOT NULL,
    "assists" INTEGER NOT NULL,
    "betrayals" INTEGER NOT NULL,
    "suicides" INTEGER NOT NULL,
    "most_kills_in_a_row" INTEGER NOT NULL,
    "seconds_alive" INTEGER NOT NULL,
    "statistics" INTEGER[],
    "medals" INTEGER[],

    CONSTRAINT "game_player_pkey" PRIMARY KEY ("game_id","player_index")
);

-- CreateTable
CREATE TABLE "halo2"."game_player_weapon" (
    "game_id" UUID NOT NULL,
    "player_index" SMALLINT NOT NULL,
    "damage_type" SMALLINT NOT NULL,
    "kills" INTEGER NOT NULL,
    "deaths" INTEGER NOT NULL,
    "betrayals" INTEGER NOT NULL,
    "suicides" INTEGER NOT NULL,
    "shots_fired" INTEGER NOT NULL,
    "shots_hit" INTEGER NOT NULL,
    "headshots" INTEGER NOT NULL,

    CONSTRAINT "game_player_weapon_pkey" PRIMARY KEY ("game_id","player_index","damage_type")
);

-- CreateTable
CREATE TABLE "halo2"."game_player_versus" (
    "game_id" UUID NOT NULL,
    "player_index" SMALLINT NOT NULL,
    "opponent_index" SMALLINT NOT NULL,
    "kills" INTEGER NOT NULL,
    "deaths" INTEGER NOT NULL,

    CONSTRAINT "game_player_versus_pkey" PRIMARY KEY ("game_id","player_index","opponent_index")
);

-- CreateTable
CREATE TABLE "halo2"."game_machine" (
    "game_id" UUID NOT NULL,
    "machine_index" SMALLINT NOT NULL,
    "machine_identifier" BYTEA NOT NULL,
    "machine_id" DECIMAL(20,0) NOT NULL,
    "connected_to_host" BOOLEAN NOT NULL,
    "host" BOOLEAN NOT NULL,
    "initial_host" BOOLEAN NOT NULL,
    "voluntary_quit" BOOLEAN NOT NULL,
    "bandwidth_events" INTEGER[],

    CONSTRAINT "game_machine_pkey" PRIMARY KEY ("game_id","machine_index")
);

-- CreateTable
CREATE TABLE "halo2"."game_event" (
    "game_id" UUID NOT NULL,
    "event_index" SMALLINT NOT NULL,
    "time" INTEGER NOT NULL,
    "event_type" SMALLINT NOT NULL,
    "player_index" SMALLINT NOT NULL,
    "victim_index" SMALLINT NOT NULL,
    "event_subtype" INTEGER NOT NULL,
    "weapon_index" INTEGER,
    "player_position" DOUBLE PRECISION[],
    "victim_position" DOUBLE PRECISION[],

    CONSTRAINT "game_event_pkey" PRIMARY KEY ("game_id","event_index")
);

-- CreateTable
CREATE TABLE "halo2"."campaign_report" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "uploaded_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "build_number" INTEGER NOT NULL,
    "campaign_id" INTEGER NOT NULL,
    "map_id" INTEGER NOT NULL,
    "scenario_path" VARCHAR(260) NOT NULL,
    "campaign_difficulty" SMALLINT NOT NULL,
    "campaign_is_cooperative" BOOLEAN NOT NULL,

    CONSTRAINT "campaign_report_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "halo2"."campaign_report_player" (
    "report_id" UUID NOT NULL,
    "controller_index" SMALLINT NOT NULL,
    "profile_name" VARCHAR(32) NOT NULL,
    "last_used_gamertag" VARCHAR(16) NOT NULL,
    "completed_solo_levels" INTEGER[],
    "controller_flags" DECIMAL(10,0) NOT NULL,
    "button_preset" SMALLINT NOT NULL,
    "joystick_preset" SMALLINT NOT NULL,
    "look_sensitivity" SMALLINT NOT NULL,
    "change_colors" INTEGER[],
    "character_type" SMALLINT NOT NULL,
    "foreground_emblem" SMALLINT NOT NULL,
    "background_emblem" SMALLINT NOT NULL,
    "emblem_flags" SMALLINT NOT NULL,

    CONSTRAINT "campaign_report_player_pkey" PRIMARY KEY ("report_id","controller_index")
);

-- CreateTable
CREATE TABLE "halo2"."web_event" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "uploaded_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "build_number" DECIMAL(10,0) NOT NULL,
    "event_type" VARCHAR(4) NOT NULL,
    "event_version" INTEGER NOT NULL,
    "payload_version" INTEGER NOT NULL,
    "payload" BYTEA NOT NULL,
    "machine_id" DECIMAL(20,0),
    "game_instance" DECIMAL(20,0),
    "cheating_player_xuid" DECIMAL(20,0),
    "cheating_player_name" VARCHAR(32),
    "local_player_xuids" DECIMAL(20,0)[],
    "local_player_gamertags" TEXT[],

    CONSTRAINT "web_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "halo2"."banned_player" (
    "player_xuid" DECIMAL(20,0) NOT NULL,
    "ban_flags" INTEGER NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "banned_player_pkey" PRIMARY KEY ("player_xuid")
);

-- CreateTable
CREATE TABLE "halo2"."banned_machine" (
    "machine_id" DECIMAL(20,0) NOT NULL,
    "ban_flags" INTEGER NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "banned_machine_pkey" PRIMARY KEY ("machine_id")
);

-- CreateTable
CREATE TABLE "halo2"."bungienet_user" (
    "player_xuid" DECIMAL(20,0) NOT NULL,
    "role" SMALLINT NOT NULL,

    CONSTRAINT "bungienet_user_pkey" PRIMARY KEY ("player_xuid")
);

-- CreateIndex
CREATE INDEX "game_game_instance_idx" ON "halo2"."game"("game_instance");

-- CreateIndex
CREATE INDEX "game_start_time_idx" ON "halo2"."game"("start_time");

-- CreateIndex
CREATE INDEX "game_finish_time_idx" ON "halo2"."game"("finish_time");

-- CreateIndex
CREATE INDEX "game_map_id_idx" ON "halo2"."game"("map_id");

-- CreateIndex
CREATE INDEX "game_player_player_xuid_idx" ON "halo2"."game_player"("player_xuid");

-- CreateIndex
CREATE INDEX "game_player_player_name_idx" ON "halo2"."game_player"("player_name");

-- CreateIndex
CREATE INDEX "game_machine_machine_id_idx" ON "halo2"."game_machine"("machine_id");

-- CreateIndex
CREATE INDEX "campaign_report_uploaded_at_idx" ON "halo2"."campaign_report"("uploaded_at");

-- CreateIndex
CREATE INDEX "campaign_report_map_id_idx" ON "halo2"."campaign_report"("map_id");

-- CreateIndex
CREATE INDEX "campaign_report_player_last_used_gamertag_idx" ON "halo2"."campaign_report_player"("last_used_gamertag");

-- CreateIndex
CREATE INDEX "web_event_uploaded_at_idx" ON "halo2"."web_event"("uploaded_at");

-- CreateIndex
CREATE INDEX "web_event_cheating_player_xuid_idx" ON "halo2"."web_event"("cheating_player_xuid");

-- CreateIndex
CREATE INDEX "web_event_machine_id_idx" ON "halo2"."web_event"("machine_id");

-- AddForeignKey
ALTER TABLE "halo2"."game_team" ADD CONSTRAINT "game_team_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "halo2"."game"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "halo2"."game_player" ADD CONSTRAINT "game_player_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "halo2"."game"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "halo2"."game_player_weapon" ADD CONSTRAINT "game_player_weapon_game_id_player_index_fkey" FOREIGN KEY ("game_id", "player_index") REFERENCES "halo2"."game_player"("game_id", "player_index") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "halo2"."game_player_versus" ADD CONSTRAINT "game_player_versus_game_id_player_index_fkey" FOREIGN KEY ("game_id", "player_index") REFERENCES "halo2"."game_player"("game_id", "player_index") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "halo2"."game_machine" ADD CONSTRAINT "game_machine_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "halo2"."game"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "halo2"."game_event" ADD CONSTRAINT "game_event_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "halo2"."game"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "halo2"."campaign_report_player" ADD CONSTRAINT "campaign_report_player_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "halo2"."campaign_report"("id") ON DELETE CASCADE ON UPDATE CASCADE;

