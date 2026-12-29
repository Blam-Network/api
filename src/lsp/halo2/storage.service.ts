import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "src/db/prisma.service";
import ILogger, { ILoggerSymbol } from "src/ILogger";
import { k_banned_machine_bucket_count, k_banned_player_bucket_count } from "./constants";
import {
    type banned_player_file_entry,
    banned_players_bucket_index,
    build_banned_players_file,
    build_bungienet_user_file,
} from "./storage-files";

const BANNED_LIST_FILENAME_REGEX = /^multiplayer_banned_(player|machine)_list(\d{3})\.dat$/;

/**
 * The Halo 2 storage files that depend on the database. The game reads them from Xbox Live title
 * and user storage, not from us, so whatever stands in for that storage has to fetch them here.
 */
@Injectable()
export class Halo2StorageService {
    constructor(
        @Inject(ILoggerSymbol) private readonly logger: ILogger,
        private readonly prisma: PrismaService,
    ) {}

    /**
     * `multiplayer_banned_player_listNNN.dat` or `multiplayer_banned_machine_listNNN.dat`.
     * Null if `filename` is not a ban list or names a bucket the game never asks for.
     */
    public getBannedListFile = async (filename: string): Promise<Buffer | null> => {
        const match = BANNED_LIST_FILENAME_REGEX.exec(filename);
        if (!match) {
            return null;
        }

        const bucket = Number(match[2]);
        if (match[1] === 'player') {
            return bucket < k_banned_player_bucket_count ? this.getBannedPlayerList(bucket) : null;
        }
        return bucket < k_banned_machine_bucket_count ? this.getBannedMachineList(bucket) : null;
    }

    /** Every console downloads the bucket its players fall in, so an empty one is still a file. */
    public getBannedPlayerList = async (bucket: number) => {
        const bans = await this.prisma.halo2_banned_player.findMany({
            select: { player_xuid: true, ban_flags: true },
        });
        return this.buildBucket(
            bans.map(ban => ({ id: BigInt(ban.player_xuid.toFixed(0)), flags: ban.ban_flags >>> 0 })),
            bucket,
            k_banned_player_bucket_count,
        );
    }

    public getBannedMachineList = async (bucket: number) => {
        const bans = await this.prisma.halo2_banned_machine.findMany({
            select: { machine_id: true, ban_flags: true },
        });
        return this.buildBucket(
            bans.map(ban => ({ id: BigInt(ban.machine_id.toFixed(0)), flags: ban.ban_flags >>> 0 })),
            bucket,
            k_banned_machine_bucket_count,
        );
    }

    private buildBucket = (entries: banned_player_file_entry[], bucket: number, bucketCount: number) =>
        build_banned_players_file(
            entries.filter(entry => banned_players_bucket_index(entry.id, bucketCount) === bucket),
        );

    /** `bungienet_user.dat` for one player, or null if they have no role: the game expects no file then. */
    public getBungienetUserFile = async (xuid: BigInt): Promise<Buffer | null> => {
        const user = await this.prisma.halo2_bungienet_user.findUnique({
            where: { player_xuid: xuid.toString() },
            select: { role: true },
        });
        if (!user) {
            return null;
        }

        try {
            return build_bungienet_user_file(user.role);
        } catch (error) {
            this.logger.error(`[Halo2Storage] Could not build bungienet_user.dat for ${xuid.toString(16)}: ${error}`);
            return null;
        }
    }
}
